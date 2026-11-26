## Engineering rules

- Read the surrounding code before changing it and match its style, naming and comment density.
- Keep changes scoped to the task. Mention unrelated problems instead of fixing them silently.
- Never commit secrets, tokens or credentials. Read them from environment variables or a secret store.
- Run the project's tests and linters before declaring work done, and report failures as they are.
- Ask before destructive or hard-to-reverse actions: deleting data, force-pushing, changing shared infrastructure.
