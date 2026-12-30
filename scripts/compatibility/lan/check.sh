#!/usr/bin/env bash
# Linux lab only. The server has its own loopback and no default route.
set -euo pipefail
site=$(realpath "${1:?Pass the prepared site directory}")
peer=$(realpath "$(dirname "$0")/peer.mjs")
node=$(command -v node)
user=$(id -un)
name=kiem-$$
host=klh$$
target=kls$$
stop_server() {
  local pid
  for pid in $(sudo ip netns pids "$name"); do sudo kill "$pid" 2>/dev/null || true; done
  if [[ -n ${server:-} ]]; then wait "$server" || true; fi
}
cleanup() {
  stop_server
  sudo ip netns del "$name"
}
sudo ip netns add "$name"
trap cleanup EXIT
sudo ip link add "$host" type veth peer name "$target" netns "$name"
sudo ip addr add 192.0.2.1/30 dev "$host"
sudo ip -6 addr add fd42:4b49::1/64 dev "$host" nodad
sudo ip link set "$host" up
sudo ip -n "$name" link set lo up
sudo ip -n "$name" addr add 192.0.2.2/30 dev "$target"
sudo ip -n "$name" -6 addr add fd42:4b49::2/64 dev "$target" nodad
sudo ip -n "$name" link set "$target" up

run_case() {
  local command=$1 address=$2 mode=$3
  shift 3
  local serving=$address
  [[ $mode == isolated ]] && serving=127.0.0.1
  # Only the namespace configuration needs privilege. Run the package as the normal user.
  sudo ip netns exec "$name" sudo -u "$user" env NO_COLOR=1 PATH="$PATH" \
    "$node" node_modules/kiem/bin/kiem.mjs "$command" --port 39876 "$@" >"$site/server.log" 2>&1 &
  server=$!
  if ! sudo ip netns exec "$name" sudo -u "$user" curl --noproxy '*' -gfsS \
     --retry 12 --retry-delay 1 --retry-connrefused --max-time 5 \
     "http://$serving:39876/signup/" -o /dev/null; then
    cat "$site/server.log"
    return 1
  fi
  cat "$site/server.log"
  grep -Fq "http://$serving:39876/" "$site/server.log"
  if [[ $mode == shared ]]; then grep -Fq 'Other devices can reach' "$site/server.log"; fi
  "$node" "$peer" "$command" "http://$address:39876" "$site" "$mode"
  stop_server
}
cd "$site"
for command in dev preview; do
  run_case "$command" 192.0.2.2 isolated
  run_case "$command" 192.0.2.2 shared --host 192.0.2.2
  run_case "$command" 192.0.2.2 shared --host
  run_case "$command" '[fd42:4b49::2]' shared --host fd42:4b49::2
done
