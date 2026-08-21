INSERT INTO tasks (
  id, stable_key, version, type, title, primary_language, target_language,
  approximate_level, learner_role, tutor_role, objective, target_concepts, published
) VALUES (
  '10000000-0000-4000-8000-000000000001',
  'order_ice_cream_en_de', 1, 'roleplay', 'Order an ice cream', 'en', 'de',
  'beginner', 'customer', 'ice_cream_vendor', 'Order an ice cream in German', '[]'::jsonb, true
) ON CONFLICT (id) DO NOTHING;

INSERT INTO task_criteria (id, task_id, key, description, required, position) VALUES
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'choose_flavour', 'Choose a flavour', true, 1),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'choose_size', 'Choose a size', true, 2),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'respond_to_price', 'Respond to the price', true, 3),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'complete_purchase', 'Complete the purchase', true, 4)
ON CONFLICT (id) DO NOTHING;
