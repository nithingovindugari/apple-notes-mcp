# Apple Notes MCP

**Your notes. Six tools. One local process.**

A small Apple Notes server for MCP clients on macOS. Two source files, no build step, no cloud service. Uses Apple's Notes automation and the official MCP SDK.

## Start

Requires Node.js 22+ and a configured Notes account on macOS. Native CRUD was tested on macOS 26.6.2 with Node 26.3.0; other macOS versions are unverified.

```sh
git clone https://github.com/nithingovindugari/apple-notes-mcp.git
cd apple-notes-mcp
npm ci
node server.mjs --check
node server.mjs --config
```

`--check` checks access without reading note bodies. Allow your client to control Notes if macOS asks. Permission is under **System Settings → Privacy & Security → Automation**; Full Disk Access is not required.

`--config` prints JSON with the absolute Node and server paths. Register its `command` and `args` in any client that supports local MCP over stdio. For **Claude Desktop**, open **Settings → Developer → Edit Config**, merge the `apple-notes` entry into `mcpServers`, then restart Claude. Keep your other server entries. See the [MCP local-server guide](https://modelcontextprotocol.io/docs/develop/connect-local-servers).

The client starts the process; no terminal needs to stay open. Use Node directly in the configuration. Regenerate the paths if you move the project or replace Node. Each client has its own registration and macOS permission. A cloud-only client cannot launch this server on your Mac.

For read-only access, use `node server.mjs --config --read-only`, or add `--read-only` to the server's `args`. It removes all three write tools.

## Use

Ask your assistant to “Find notes with Meeting in the title,” “Read that note,” or “Create a note called Weekend plans.” The assistant handles IDs and revisions.

| Tool | Behavior |
| --- | --- |
| `list_folders` | Folder IDs, names, and accounts |
| `list_notes` | Title search, folder filter, and pagination; no bodies |
| `read_note` | Plain text and a revision for subsequent writes |
| `create_note` | Create in the default folder or a specified folder ID |
| `update_note` | Replace text and optionally the title, with a current revision |
| `delete_note` | Delete one exact ID, with a current revision |

For create/update, `text` excludes the title. HTML and Markdown are stored literally. Updates remove rich formatting and refuse notes with attachments. Locked notes and Recently Deleted are excluded. Deletion uses Notes' own operation; recovery depends on the account and may be unavailable.

## Write safeguards and limits

- Revisions hash the observed contents and metadata. The bridge checks them again before mutation. Apple Events provide no atomic compare-and-write across clients, so a concurrent edit can still race.
- Cancelled queued requests never reach Notes; cancellation during the revision read prevents the write. An Apple Event already delivered cannot be rolled back. After interruption or timeout, check Notes before retrying.
- At most 16 requests may be active or queued. Additional requests return a busy error until capacity is available.
- Inputs accept up to 100,000 text characters. Generated HTML must fit 1,000,000 characters **before** writing; many line breaks can reach that limit sooner. Reads also cap plain text at 200,000 characters.
- If a write completes and its ID is available but reading its contents fails, the result contains `id`, `written: true`, and `needs_read: true`, without a revision. Read that ID; do not repeat the write. If creation succeeds but its new ID cannot be retrieved, the server reports an uncertain failure; find the note in Notes before retrying.
- Notes exposes no trash flag. The bridge uses Apple's system localization table to recognize Recently Deleted, including translated names. Ordinary folders with those names are also excluded. Missing localization data makes access fail closed; an OS change may require a bridge update.

## Security

No network listener, outbound requests, stored note copies, or note-body logs in this server. Notes retains its normal account syncing. Requests travel as JSON on stdin to a fixed `/usr/bin/osascript` script; user text never becomes executable code. Text is HTML-escaped before storage.

Results go to your MCP client and may be sent to its model provider. Note contents are labeled untrusted. This does not guarantee resistance to model prompt injection; keep your client's write/delete approval controls enabled or use read-only mode.

Dependencies are pinned, install scripts are disabled, and the package is private to prevent accidental npm publication. No community Notes server code was imported. Existing alternatives include [sweetrb/apple-notes-mcp](https://github.com/sweetrb/apple-notes-mcp) and [TheInkedEngineer/apple-notes-mcp](https://github.com/TheInkedEngineer/apple-notes-mcp). This project's focus is a small plain-text interface with tested write safeguards.

## Verify and contribute

```sh
npm run check           # Syntax, MCP protocol, and regression tests; no Notes access
npm run test:live       # Create/read/update/delete one disposable note on your Mac
npm audit
npm audit signatures
```

CI runs offline checks and dependency audits on Node 22, 24, and 26. Native Notes access is tested separately; CI has no signed-in Notes account. On 2026-12-08, the local audit reported zero known vulnerabilities and verified signatures and provenance for three installed packages. An audit is evidence about known issues, not a guarantee that code is harmless.

The live test never edits an existing note. Its disposable note may remain in Recently Deleted. Contributions should include a test that fails before the fix; keep the two-file runtime small. Report security issues privately through GitHub's security reporting if enabled; never attach personal notes or credentials to an issue.

[MIT licensed](LICENSE).
