import type { RealtimeTutorConfiguration } from '@language-learner/backend';
import { buildOpenAIRealtimeTranscriptionPrompt } from '@language-learner/openai-realtime';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { AppConfig } from '../config.js';

export type RealtimeClientSecret = {
  value: string;
  expiresAt?: number;
};

export interface RealtimeTutorProvider {
  createClientSecret(
    safetyIdentifier: string,
    configuration: RealtimeTutorConfiguration,
  ): Promise<RealtimeClientSecret>;
}

@Injectable()
export class OpenAIRealtimeProvider implements RealtimeTutorProvider {
  constructor(private readonly config: AppConfig) {}

  async createClientSecret(
    safetyIdentifier: string,
    configuration: RealtimeTutorConfiguration,
  ): Promise<RealtimeClientSecret> {
    if (!this.config.OPENAI_API_KEY) {
      throw new ServiceUnavailableException(
        'OPENAI_API_KEY is required for realtime sessions',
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
        body: JSON.stringify({
          session: this.buildSessionConfiguration(configuration),
        }),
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

  private buildSessionConfiguration(
    configuration: RealtimeTutorConfiguration,
  ): Record<string, unknown> {
    return {
      type: 'realtime',
      model: this.config.OPENAI_REALTIME_MODEL,
      instructions: configuration.instructions,
      max_output_tokens: 220,
      audio: {
        input: {
          noise_reduction: { type: 'near_field' },
          transcription: {
            model: this.config.OPENAI_REALTIME_TRANSCRIPTION_MODEL,
            prompt: buildOpenAIRealtimeTranscriptionPrompt({
              primaryLanguage: configuration.primaryLanguage,
              targetLanguage: configuration.targetLanguage,
            }),
          },
          turn_detection: {
            type: 'semantic_vad',
            eagerness: 'low',
            create_response: true,
            interrupt_response: true,
          },
        },
        output: {
          voice: 'marin',
          speed: configuration.speechSpeed === 'slow' ? 0.85 : 1,
        },
      },
      tools: configuration.tools.map((tool) => ({
        type: 'function',
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      })),
      tool_choice: 'auto',
    };
  }
}
