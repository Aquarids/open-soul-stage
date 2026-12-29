set -eu
cd "$(dirname "$0")"
case ${1:-} in
  --cache-only|--cache-preview) ;;
  *) docker compose up -d --build --wait "$@" ;;
esac
layers=$(docker buildx du --format '{{.ID}}|{{.Reclaimable}}|{{.CreatedAt}}|{{join .Parents ","}}|{{.Description}}')
ids=$(printf '%s\n' "$layers" | awk -F '|' '
function branch(id, group, stop,    k) {
  for (k=id; k && k!=stop; k=parent[k]) {
    candidate[k]=1
    if (!free[id]) keep[k]=1
  }
  if (created[id] > created[newest[group]]) newest[group]=id
}
$1 ~ /^[a-z0-9]+$/ {
  free[$1]=($2=="true")
  created[$1]=$3
  parent[$1]=$4
  step[$1]=$5
  sub(/^\[[^]]*\] /, "", step[$1])
}
END {
  for (id in step) {
    p=parent[id]
    if (step[id]=="COPY workbench/frontend ./" && step[p]=="COPY workbench/backend /app/workbench/backend" && step[parent[p]]=="COPY src /app/src")
      frontend[id]=1
  }
  for (id in step) {
    p=parent[id]
    if (frontend[id] || (frontend[p] && step[id] ~ / -c npm run build$/)) {
      root=id
      while (root && step[root]!="WORKDIR /app/workbench/frontend") root=parent[root]
      if (root) branch(id,"build",root)
    }
    if (step[id]=="COPY --from=build /app/workbench/frontend/dist dist" && step[p]=="COPY workbench/backend workbench/backend" && step[parent[p]]=="COPY --from=build /app/src src")
      branch(id,"runtime",parent[parent[parent[p]]])
    if (step[id]=="COPY workbench/avatar-worker/*.mjs ./") {
      root=p
      while (root && step[root]!="COPY workbench/avatar-worker/package*.json ./") root=parent[root]
      if (root) branch(id,"worker",parent[root])
    }
    if (step[id] ~ / -c chmod 444 headless\.jar$/ && step[p] ~ /psd2live\/releases\/.*headless\.jar/ && step[parent[parent[p]]]=="WORKDIR /engine") {
      jre=parent[parent[parent[p]]]
      if (step[jre]=="COPY --from=jre /opt/java/openjdk /opt/java/openjdk") branch(id,"engine",parent[jre])
    }
  }
  for (group in newest)
    for (k=newest[group]; k; k=parent[k]) keep[k]=1
  for (id in candidate)
    if (free[id] && !keep[id]) {printf "%s%s", sep,id;sep="|"}
}')
if [ -n "$ids" ]; then
  if [ "${1:-}" = "--cache-preview" ]; then
    docker buildx du --filter "id~=^($ids)$"
  else
    docker buildx prune --all --force --filter "id~=^($ids)$"
  fi
fi
