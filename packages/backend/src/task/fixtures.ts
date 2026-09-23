import { validateTask, type RoleplayTask } from './task.js';

export const orderIceCreamEnDe = validateTask({
  id: '10000000-0000-4000-8000-000000000001',
  version: 1,
  type: 'roleplay',
  title: 'Order an ice cream',
  scenario: 'You are ordering ice cream from a vendor at an ice-cream shop.',
  primaryLanguage: 'en',
  targetLanguage: 'de',
  approximateLevel: 'beginner',
  learnerRole: 'customer',
  tutorRole: 'ice_cream_vendor',
  objective: 'Order an ice cream in German',
  criteria: [
    {
      id: '20000000-0000-4000-8000-000000000001',
      key: 'choose_flavour',
      description: 'Choose a flavour',
      required: true,
      position: 1,
    },
    {
      id: '20000000-0000-4000-8000-000000000002',
      key: 'choose_size',
      description: 'Choose a size',
      required: true,
      position: 2,
    },
    {
      id: '20000000-0000-4000-8000-000000000003',
      key: 'respond_to_price',
      description: 'Respond to the price',
      required: true,
      position: 3,
    },
    {
      id: '20000000-0000-4000-8000-000000000004',
      key: 'complete_purchase',
      description: 'Complete the purchase',
      required: true,
      position: 4,
    },
  ],
  targetConcepts: [],
  published: true,
}) satisfies RoleplayTask;
