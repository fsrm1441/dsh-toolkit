# Session overview

Adds an **Overview** tab to the session View row beside **Chat** (and
**Trajectory** when developer tools are enabled).

## What it shows

| Area | Figures |
|---|---|
| Header | Session title, status chip, short session ID, last activity |
| Activity | Completed turns, completed steps, model time, tool time |
| Token usage | Total, input, cache read, cache write, output, cache-hit share, composition bar |
| Model | Active route (the next request's selection, otherwise the last request), provider, reasoning effort |
| Context | Estimated next prompt against the route window, with a near-window warning and an over-window state |
| Throughput | Average first-token latency, output tokens per second |
| Session | Session ID, working directory, last activity |

## How it works

The view registers into the `conversation.view` slot and reads the standard
session slot props (`useSession`, `useSessions`, `useProjection`). Every figure
comes from a Host-computed session projection (`title`, `sessionStats`,
`tokenUsage`, `contextPressure`, `modelSelection`, `workingDirectory`).

Activity counts and token totals cover the whole durable log, so paging and
compaction do not change them. The context card is different by design: it
shows the token meter's live estimate of the next prompt, which moves with the
surface and drops after compaction.

The plugin makes no network requests and writes no session events. It stores no
state: everything is derived on render and disappears with the view.

## Limitations

- The tab appears for sessions that already have content. The blank **New
  Session** home has no View row, and a session with draft input keeps the home
  until its first turn.
- A projection the composed profile does not provide (for example without the
  token meter) leaves its card in an empty state instead of failing.
- Figures refresh with the session's projection updates; nothing polls.
- Text is provided in English and Simplified Chinese; other locales fall back to
  English. Integers and dates follow the active UI language, not the browser's.

## Layout

The page uses the same message column as Chat on both main and embedded
conversations (`--dsh-chat-content-width` plus the composer clearance), and only
`--dsw-alias-*` theme tokens, so it follows light and dark themes and narrow
columns.
