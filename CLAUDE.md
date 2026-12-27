# Assistant Emily - Claude Code Rules

For all development workflows, coding standards, and project-specific guidelines, please refer to the `AGENTS.md` file located in the project root.

## Standard Development Workflow (6 Steps)
All tasks must strictly follow the 6-step workflow defined in `AGENTS.md`:
1. **GitHub Issue**: Create an issue before starting work.
2. **Dev & Test**: Implement and pass all unit tests (`npm test`, `npm run check`).
3. **Docs**: Update `CHANGELOG.md` and relevant documentation.
4. **Commit & Push**: Commit with clear messages and push to the `develop` branch.
5. **Test Deploy**: Deploy to PlugVaults via `npm run deploy`.
6. **Final Check**: Verify all steps are complete before claiming task completion.
