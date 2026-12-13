import {
  textTutorReplySchema,
  type TextConversationContext,
  type TextConversationProvider,
} from '@language-learner/backend';
import { ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';
import type { AppConfig } from '../config.js';

export class OpenAITextConversationProvider
  implements TextConversationProvider
{
  constructor(
    private readonly config: AppConfig,
    private readonly request: typeof fetch = fetch,
  ) {}
  async reply(context: TextConversationContext): Promise<unknown> {
    if (!this.config.OPENAI_API_KEY)
      throw new ServiceUnavailableException('Text conversation is unavailable');
    const { $schema: _dialect, ...schema } =
      z.toJSONSchema(textTutorReplySchema);
    try {
      const response = await this.request(
        'https://api.openai.com/v1/responses',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.config.OPENAI_API_KEY}`,
            'Content-Type': 'application/json',
          },
          signal: AbortSignal.timeout(60_000),
          body: JSON.stringify({
            model: this.config.OPENAI_TEXT_CONVERSATION_MODEL,
            store: false,
            reasoning: { effort: 'low' },
            max_output_tokens: 3_000,
            input: [
              { role: 'developer', content: context.instructions },
              ...context.messages,
              ...(context.opening
                ? [
                    {
                      role: 'user',
                      content: 'Begin the roleplay with your opening greeting.',
                    },
                  ]
                : []),
            ],
            text: {
              format: {
                type: 'json_schema',
                name: 'text_tutor_reply',
                strict: true,
                schema,
              },
            },
          }),
        },
      );
      if (!response.ok) throw new Error(`Provider HTTP ${response.status}`);
      const payload = z
        .object({
          status: z.literal('completed'),
          output: z.array(
            z.object({
              content: z
                .array(
                  z.object({ type: z.string(), text: z.string().optional() }),
                )
                .optional(),
            }),
          ),
        })
        .parse(await response.json());
      const text = payload.output
        .flatMap((item) => item.content ?? [])
        .filter((item) => item.type === 'output_text')
        .map((item) => item.text ?? '')
        .join('');
      return textTutorReplySchema.parse(JSON.parse(text));
    } catch {
      throw new ServiceUnavailableException(
        'The tutor could not reply. Retry your message.',
      );
    }
  }
}
