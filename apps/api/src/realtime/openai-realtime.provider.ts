import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { AppConfig } from '../config.js';

export type RealtimeClientSecret = {
  value: string;
  expiresAt?: number;
};

export interface RealtimeTutorProvider {
  createClientSecret(safetyIdentifier: string): Promise<RealtimeClientSecret>;
}

@Injectable()
export class OpenAIRealtimeProvider implements RealtimeTutorProvider {
  constructor(private readonly config: AppConfig) {}

  async createClientSecret(
    safetyIdentifier: string,
  ): Promise<RealtimeClientSecret> {
    if (!this.config.OPENAI_API_KEY) {
      throw new ServiceUnavailableException(
        'OPENAI_API_KEY is required for the realtime spike',
      );
    }

    const response = await fetch(
      'https://api.openai.com/v1/realtime/client_secrets',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.OPENAI_API_KEY}`,
          'Content-Type': 'application/json',
          'OpenAI-Safety-Identifier': safetyIdentifier,
        },
        body: JSON.stringify({ session: this.buildSessionConfiguration() }),
      },
    );

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new ServiceUnavailableException(
        `OpenAI client-secret request failed (${response.status}): ${detail}`,
      );
    }

    const payload = (await response.json()) as {
      value?: unknown;
      expires_at?: unknown;
    };
    if (typeof payload.value !== 'string') {
      throw new ServiceUnavailableException(
        'OpenAI returned an invalid client secret',
      );
    }

    return {
      value: payload.value,
      ...(typeof payload.expires_at === 'number'
        ? { expiresAt: payload.expires_at }
        : {}),
    };
  }

  private buildSessionConfiguration(): Record<string, unknown> {
    return {
      type: 'realtime',
      model: this.config.OPENAI_REALTIME_MODEL,
      instructions:
        'This is a transport spike, not a lesson. Speak briefly. When the user asks you to record the spike event, call record_spike_event exactly once. Continue after the tool result.',
      audio: {
        input: {
          turn_detection: {
            type: 'semantic_vad',
            eagerness: 'low',
            create_response: true,
            interrupt_response: true,
          },
        },
        output: { voice: 'marin' },
      },
      tools: [
        {
          type: 'function',
          name: 'record_spike_event',
          description:
            'Record proof that the Realtime function-call data channel works.',
          parameters: {
            type: 'object',
            properties: {
              proof: {
                type: 'string',
                description: 'A short description of what was proven.',
              },
            },
            required: ['proof'],
            additionalProperties: false,
          },
        },
      ],
      tool_choice: 'auto',
    };
  }
}
