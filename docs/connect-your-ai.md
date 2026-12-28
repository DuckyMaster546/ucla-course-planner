# Connect your AI — UCLA Course Planner MCP server

Plan your Samueli degree inside the AI app you already use. This repo ships
an [MCP (Model Context Protocol)](https://modelcontextprotocol.io) server
over the same engine as the web app and CLI, so Claude, ChatGPT, Gemini,
Grok, Muse, Cursor, and other MCP clients can call the planner as tools:
list majors, get requirements, import DARS/course lists, create/validate
plans, check progress, compare scenarios, check study-abroad rules, export.

**Privacy:** the server is stateless. Plan data is passed in and out per
call and never stored. It serves only public catalog/requirement data, so no
auth and no UCLA login — ever. Strip name/UID from DARS pastes before
sharing them with any AI app.

**Unofficial tool**, not affiliated with UCLA. Verify plans in DARS and with
a Samueli adviser. Every tool response carries the catalog year + disclaimer.

> Connector menus, plan eligibility, and region rules change often. The steps
> below were current as of Dec 2026 — check your vendor's help pages if a
> menu has moved.

## Option A — Remote connector (paste one URL)

Requires the server deployed at a public HTTPS URL (see "Deploying" below).
Once you have the URL (e.g. `https://planner.example.edu/mcp`):

### Claude (claude.ai / Claude Desktop)
All plans. **Customize → Connectors → Add custom connector**, paste the MCP
server URL, save, then enable it in a chat's connector menu.

### ChatGPT
Paid plans (Plus/Pro/Business/Enterprise/Education; custom MCP servers may
need Developer Mode / workspace admin enablement). **Settings → Connectors
(or Plugins) → Add custom MCP server**, paste the URL.

### Gemini
US, personal accounts, 18+ (as of Dec 2026). **Settings → Connected Apps →
add custom app / MCP server**, paste the URL.

### Grok
Go to **grok.com/connectors → Custom**, add the MCP server URL.

### Muse
Add it as a **custom connector** with the MCP server URL in Muse's connector
settings.

## Option B — Local stdio server (no hosting)

For Claude Code, Gemini CLI, Cursor, and other clients that launch a local
process. Clone the repo, `npm install`, then configure:

### Claude Code
```bash
claude mcp add ucla-course-planner -- npx tsx /path/to/ucla-course-planner/packages/mcp-server/src/stdio.ts
```
Or in `.mcp.json`:
```json
{
  "mcpServers": {
    "ucla-course-planner": {
      "command": "npx",
      "args": ["tsx", "/path/to/ucla-course-planner/packages/mcp-server/src/stdio.ts"]
    }
  }
}
```

### Gemini CLI / Cursor
Same `mcpServers` JSON shape in their MCP settings files
(`~/.gemini/settings.json`, Cursor's MCP settings), pointing at the stdio
entry above.

### Claude Code skill (no MCP needed)
`skills/ucla-course-planner/` teaches an agent to drive the CLI directly —
see the skill's Installation section. If both are available, prefer MCP
tools; the CLI is the fallback.

## Example prompts

- "Use the UCLA planner: I'm a CSE transfer starting Fall 2026. Here's my
  course list… can I graduate in 2 years?"
- "Import this DARS audit (name/UID removed) and tell me what's left for EE."
- "Compare 3 years no minor vs 4 years with a Statistics and Data Science
  minor and a Fall abroad term."
- "Validate this plan and fix the prerequisite errors."
- "Export my plan as a markdown table for my adviser."

## Tools

`list_majors` · `get_major_requirements` · `new_plan` · `import_dars` ·
`import_courses` · `validate_plan` · `check_progress` · `compare_scenarios` ·
`abroad_check` · `export_plan` · `gpa_plan` ·
`graduation_report`

## Deploying the remote server (maintainers)

Not deployed by default — hosting is the maintainer's choice.

```bash
npm install
PORT=3001 npm run mcp:http   # Streamable HTTP at /mcp, health at /health
```

Deploy that process behind HTTPS on any Node host/container (Fly.io, Render,
Railway, a campus VM, …), point a domain at it, and publish the
`https://your-domain/mcp` URL for students to paste into their AI app.
Set `UCLA_PLANNER_DATA_DIR` if the data files live outside the repo layout.
No database, no secrets, no student-data retention: safe to run read-only
and public. Put a CDN/rate limit in front if it gets popular.
