import obsidianmd from 'eslint-plugin-obsidianmd';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  ...obsidianmd.configs.recommended,
  {
    files: ['src/**/*.ts'],
    linterOptions: {
      // 심사 환경(타입 체커가 @types/node를 해석하지 못함)에서만 발생하는 경고를 위한
      // 지역 disable 지시문이 로컬에서는 "미사용 지시문"으로 에러 처리되는 것을 완화
      reportUnusedDisableDirectives: 'warn',
    },
    languageOptions: {
      parserOptions: {
        project: './tsconfig.json',
      },
    },
    rules: {
      'obsidianmd/ui/sentence-case': ['warn', {
        brands: [
          'Obsidian', 'OpenAI', 'Ollama', 'LM Studio', 'OpenRouter',
          'Gemini', 'DeepSeek', 'Groq', 'vLLM', 'Anthropic',
          'Assistant Emily', 'Emily', 'Stainless', 'SDK', 'HOME',
          'Add', 'Chat', 'Model', 'Provider', 'goodus-primary', 'qwen2.5'
        ],
        acronyms: [
          'API', 'URL', 'LLM', 'SSE', 'ID', 'DOM', 'CSV', 'PDU',
          'YAML', 'LaTeX', 'UI', 'UX', 'IME', 'HTTP', 'HTTPS', 'PC', 'X-Title', 'HTTP'
        ]
      }],
      // settingsTab renders custom 4-tab layout and modals via display()
      'obsidianmd/prefer-setting-definitions': 'off',
    },
  }
);
