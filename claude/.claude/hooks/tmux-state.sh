#!/usr/bin/env bash
# Set the agent state on the tmux window (window option @agent_state).
# Usage: tmux-state.sh working|waiting|done|clear
cat >/dev/null 2>&1   # Discard the hook JSON input.
[ -z "$TMUX_PANE" ] && exit 0
state="$1"
win=$(tmux display -p -t "$TMUX_PANE" '#{window_id}' 2>/dev/null) || exit 0
if [ "$state" = done ]; then
  # Do not alert when the user already looks at this window.
  seen=$(tmux display -p -t "$TMUX_PANE" '#{&&:#{window_active},#{session_attached}}')
  [ "$seen" = 1 ] && state=clear
fi
if [ "$state" = clear ]; then
  tmux set -wu -t "$win" @agent_state 2>/dev/null
else
  tmux set -w -t "$win" @agent_state "$state" 2>/dev/null
fi
exit 0
