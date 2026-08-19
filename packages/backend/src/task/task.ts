import { DomainError } from '../shared/domain-error.js';

export type TaskCriterion = {
  id: string;
  key: string;
  description: string;
  required: boolean;
  position: number;
};

export type RoleplayTask = {
  id: string;
  version: number;
  type: 'roleplay';
  title: string;
  primaryLanguage: string;
  targetLanguage: string;
  approximateLevel: string;
  learnerRole: string;
  tutorRole: string;
  objective: string;
  criteria: readonly TaskCriterion[];
  targetConcepts: readonly string[];
  published: boolean;
};

export function validateTask(task: RoleplayTask): RoleplayTask {
  if (task.criteria.length === 0) {
    throw new DomainError(
      'invalid_command',
      'A roleplay task requires completion criteria',
    );
  }
  const keys = new Set(task.criteria.map((criterion) => criterion.key));
  if (keys.size !== task.criteria.length) {
    throw new DomainError('invalid_command', 'Criterion keys must be unique');
  }
  return { ...task, criteria: [...task.criteria] };
}

export type TaskSnapshot = Pick<
  RoleplayTask,
  | 'id'
  | 'version'
  | 'type'
  | 'title'
  | 'primaryLanguage'
  | 'targetLanguage'
  | 'learnerRole'
  | 'tutorRole'
  | 'objective'
  | 'criteria'
>;

export function snapshotTask(task: RoleplayTask): TaskSnapshot {
  return {
    id: task.id,
    version: task.version,
    type: task.type,
    title: task.title,
    primaryLanguage: task.primaryLanguage,
    targetLanguage: task.targetLanguage,
    learnerRole: task.learnerRole,
    tutorRole: task.tutorRole,
    objective: task.objective,
    criteria: task.criteria.map((criterion) => ({ ...criterion })),
  };
}
