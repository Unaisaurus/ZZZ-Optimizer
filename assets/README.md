# Your own pictures (optional)

The app shows agent pictures from enka.network by default, or initials when those can't load.
To use your own images instead (for example from your "ZZZ Useful pngs" folder):

1. Put agent images in `assets/agents/`, named after the agent, e.g. `Miyabi.png`, `Astra Yao.png`.
2. In the app: **Data → Display → Agent pictures → My own files**.
3. If your files are named differently, change the pattern there, e.g. `assets/agents/{name} Avatar.png`.
   Placeholders: `{name}` (short name), `{fullName}` (e.g. Hoshimi Miyabi), `{key}` (e.g. astra-yao), `{id}`.

This works when you open the app from this folder or GitHub Pages. The single-file build can't use them,
and the claude.ai copy only shows pictures that were uploaded with it (ask Claude to add them).
