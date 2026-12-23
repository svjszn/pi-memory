# Pi Memory

Keep local project notes in stock Pi. The package works independently and uses the same profile directory and note format as Pi Extended.

## Installation

With Pi installed, run the following command.

~~~sh
pi install git:github.com/svjszn/pi-memory
~~~

Restart Pi or run `/reload`. To uninstall, run `pi remove git:github.com/svjszn/pi-memory`.

## Controls

Open `/memory` to browse the index. Use Tab and Shift+Tab to switch topics. Press N to add a topic, E to edit, D to delete with confirmation, T to toggle automatic memory or Esc to close. In the editor, keep the Title and Summary lines and press Ctrl+S to save.

| Command | Action |
| --- | --- |
| `/memory add` | Create a topic with a new ID. |
| `/memory read <id>` | Display a note. |
| `/memory edit <id>` | Edit a topic. |
| `/memory delete <id>` | Delete a topic directly, without a confirmation prompt. |
| `/memory off` | Stop automatic summaries and disable the agent's memory tool for this project. Saved notes remain available to you. |
| `/memory on` | Resume automatic memory. |

Automatic memory starts enabled. Pi receives the summary index before each run. The agent can use `project_memory` to read details and maintain durable project decisions and preferences. Keep sensitive information out of notes. Summaries and any details the agent reads may be sent to your model provider.

Notes live under `<agent-dir>/pi-extended/projects/<project-key>/memory/`. Git worktrees of the same repository share notes. Outside Git, the working directory identifies the project. Each project supports up to 32 topics. IDs use lowercase letters, digits and hyphens, start with a letter or digit and have at most 64 characters. The ID `memory` is reserved for the index.

Pi Modes 0.2.2 and Pi Permissions 0.1.1 support listing and reading notes in Plan, Ask and Deny. Plan and Deny block agent saves and deletions. Ask requires approval for each change. The user can still manage notes through `/memory`.

## Development

Use Node.js 22.19.0 or later. Pi loads the TypeScript entry point directly. The tests exercise the compiled output.

~~~sh
npm ci
npm run check
npm test
~~~

To include integration tests, clone and build [pi-modes](https://github.com/svjszn/pi-modes) and [pi-permissions](https://github.com/svjszn/pi-permissions) alongside this repository. Set `PI_PACKAGES_TEST_ROOT` to the absolute path of their parent directory before running `npm test`.
