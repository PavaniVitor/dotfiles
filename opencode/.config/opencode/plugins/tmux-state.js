// Set the agent state on the tmux window (window option @agent_state).
// It does the same as the Claude Code hook in ~/.claude/hooks/tmux-state.sh:
//   working = running | waiting = asks for permission or an answer | done = finished
import { appendFile } from "node:fs/promises"
import { execFile, execFileSync } from "node:child_process"

const pane = process.env.TMUX_PANE
const DEBUG = "/tmp/opencode/tmux-state.log"

function log(msg) {
  void appendFile(DEBUG, `${new Date().toISOString()} ${msg}\n`).catch(() => {})
}

function tmux(args) {
  return new Promise((resolve) =>
    execFile("tmux", args, (err, stdout, stderr) => {
      if (err) log(`tmux ${JSON.stringify(args)} failed: ${stderr || err.message}`)
      resolve(err ? "" : stdout.trim())
    }),
  )
}

async function setState(state) {
  if (!pane) return
  const win = await tmux(["display", "-p", "-t", pane, "#{window_id}"])
  if (!win) return
  if (state === "done") {
    // Do not alert when the user already looks at this window.
    const seen = await tmux(["display", "-p", "-t", pane, "#{&&:#{window_active},#{session_attached}}"])
    if (seen === "1") state = "clear"
  }
  log(`setState ${state} win=${win}`)
  if (state === "clear") await tmux(["set", "-wu", "-t", win, "@agent_state"])
  else await tmux(["set", "-w", "-t", win, "@agent_state", state])
}

// V2 plugin API: default export with an id and a setup function.
export default {
  id: "tmux-state",
  setup(ctx) {
    log(`setup pane=${pane}`)
    if (!pane) return
    const busy = new Set() // Sessions (subagents included) that run now.
    const asking = new Set() // Permissions and questions without an answer.
    let last = "clear"

    const refresh = () => {
      const next = asking.size ? "waiting" : busy.size ? "working" : last === "clear" ? "clear" : "done"
      log(`refresh busy=${[...busy].join(",")} asking=${[...asking].join(",")} -> ${next}`)
      if (next === last) return
      last = next
      setState(next)
    }

    const controller = new AbortController()
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({ signal: controller.signal })) {
          const p = event.data ?? {}
          log(`event ${event.type} session=${p.sessionID ?? "-"}`)
          switch (event.type) {
            case "session.status":
              if (p.status?.type === "idle") busy.delete(p.sessionID)
              else if (p.sessionID) busy.add(p.sessionID)
              break
            case "session.step.started":
            case "session.execution.started":
              busy.add(p.sessionID)
              break
            case "session.idle":
            case "session.execution.succeeded":
            case "session.execution.failed":
            case "session.execution.interrupted":
            case "session.deleted":
              busy.delete(p.sessionID)
              break
            case "permission.asked":
              asking.add(p.id)
              break
            case "permission.replied":
              asking.delete(p.requestID)
              break
            case "form.created":
              asking.add(p.form?.id)
              break
            case "form.replied":
            case "form.cancelled":
              asking.delete(p.id)
              break
            default:
              continue
          }
          refresh()
        }
      } catch (err) {
        log(`subscription error: ${err?.stack ?? err}`)
      }
    })()

    process.on("exit", () => {
      // Synchronous call: the process exits now.
      try {
        execFileSync("tmux", ["set", "-wu", "-t", pane, "@agent_state"])
      } catch {}
    })

    return () => controller.abort()
  },
}
