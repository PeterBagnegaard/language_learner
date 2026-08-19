import type { NextConfig } from 'next';

const config: NextConfig = {
  agentRules: false,
  transpilePackages: ['@language-learner/openai-realtime'],
};

export default config;
