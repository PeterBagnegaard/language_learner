import {
  DomainError,
  mergeTaskKeywords,
  taskKeywordsSchema,
  type KeywordGenerationContext,
  type TaskKeywordProvider,
} from '@language-learner/backend';
import { DatabaseConnection, tasks } from '@language-learner/database';
import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { APP_DATABASE } from '../database.js';
import { Phase1Repository } from '../phase1/phase1.repository.js';
export const TASK_KEYWORD_PROVIDER = Symbol('TASK_KEYWORD_PROVIDER');

@Injectable()
export class TaskKeywordService {
  constructor(
    @Inject(Phase1Repository) private readonly repository: Phase1Repository,
    @Inject(APP_DATABASE) private readonly connection: DatabaseConnection,
    @Inject(TASK_KEYWORD_PROVIDER)
    private readonly provider: TaskKeywordProvider,
  ) {}
  async generateDraft(
    subject: string,
    input: Omit<KeywordGenerationContext, 'primaryLanguage' | 'targetLanguage'>,
  ) {
    const learner = await this.repository.getLearner(subject);
    if (!learner)
      throw new DomainError('not_found', 'Learner profile not found');
    return {
      items: taskKeywordsSchema.parse(
        await this.provider.generate({
          ...input,
          primaryLanguage: learner.primaryLanguage,
          targetLanguage: learner.targetLanguage,
        }),
      ),
    };
  }
  private async getOwnedTask(subject: string, taskId: string) {
    const learner = await this.repository.getLearner(subject);
    if (!learner) throw new DomainError('not_found', 'Task not found');
    const task = await this.repository.getCurrentOwnedTask(
      taskId,
      learner.ownerUserId,
    );
    if (!task) throw new DomainError('not_found', 'Task not found');
    return task;
  }
  async list(subject: string, taskId: string) {
    const task = await this.getOwnedTask(subject, taskId);
    return { items: taskKeywordsSchema.parse(task.keywords ?? []) };
  }
  async add(subject: string, taskId: string, meaning?: string) {
    const task = await this.getOwnedTask(subject, taskId);
    const { items: existing } = await this.list(subject, taskId);
    if (!meaning && existing.length) return { items: existing };
    if (existing.length >= 50)
      throw new DomainError(
        'invalid_command',
        'A task can have at most 50 keywords',
      );
    const additions = taskKeywordsSchema.parse(
      await this.provider.generate({
        title: task.title,
        scenario: task.scenario,
        objective: task.objective,
        learnerRole: task.learnerRole,
        tutorRole: task.tutorRole,
        primaryLanguage: task.primaryLanguage,
        targetLanguage: task.targetLanguage,
        ...(meaning ? { meaning } : {}),
      }),
    );
    return this.connection.database.transaction(async (transaction) => {
      const [row] = await transaction
        .select({ keywords: tasks.keywords })
        .from(tasks)
        .where(eq(tasks.id, task.id))
        .for('update');
      if (!row) throw new DomainError('not_found', 'Task not found');
      // Concurrent generation must not overwrite a list or lose an added word.
      if (!meaning && row.keywords.length) return { items: row.keywords };
      const items = mergeTaskKeywords(row.keywords, additions);
      if (JSON.stringify(items) === JSON.stringify(row.keywords)) {
        return { items };
      }
      await transaction
        .update(tasks)
        .set({ keywords: items, version: sql`${tasks.version} + 1` })
        .where(eq(tasks.id, task.id));
      return { items };
    });
  }
}
