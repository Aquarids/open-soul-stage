export function actionOptions(here, current, active, self) {
  const choices = new Map();
  const blocked = new Set(here.realm.blockedActions);
  function option(key, action) {
    let id = key;
    for (let i = 2; choices.has(id); i++) id = key + "#" + i;
    choices.set(id, action);
    return id;
  }
  for (const row of here.sources ?? [])
    option(row.op, { op: "acquire", target: row.op });
  const stock = [...new Set(here.bag)];
  if (self && stock.length && !blocked.has("give")) {
    for (const peer of here.residents) {
      if (peer.id !== self && peer.nearby && !peer.asleep)
        peer.gifts = stock.map((item) =>
          option("give:" + peer.name + ":" + item, {
            op: "give",
            target: peer.id,
            item,
            to: peer.id,
          }),
        );
    }
  }
  here.objects = here.objects.map((o) => {
    const at = o.uid === current;
    const actions = o.actions
      .filter(
        (op) =>
          !(at && op === "approach") && !blocked.has("use") && !blocked.has(op),
      )
      .map((operation) =>
        option(operation + ":" + o.uid, {
          op: "use",
          target: o.uid,
          operation,
        }),
      );
    if (o.canPlace)
      for (const item of new Set(here.bag))
        actions.push(
          option("place:" + o.uid + ":" + item, {
            op: "place_item",
            target: o.uid,
            item,
          }),
        );
    if (o.canTake)
      for (const item of new Set(o.placed.map((v) => v.name)))
        actions.push(
          option("take:" + o.uid + ":" + item, {
            op: "take_item",
            target: o.uid,
            item,
          }),
        );
    return {
      uid: o.uid,
      name: o.name,
      actions,
      at,
      held: o.held,
      on: o.on,
      amount: o.amount,
      occupied: o.occupied,
      blockedBy: o.blockedBy,
      owner: o.owner,
      offer: o.actions.includes("collect") ? o.offer : undefined,
      itemsOnSurface: o.placed?.map((v) => v.name),
    };
  });
  here.activities = here.activities
    .filter((a) => a.target !== active)
    .map((a) => ({
      op: option(a.kind + ":" + a.objectId, {
        op: "activity",
        target: a.target,
      }),
      title: a.title,
      minutes: a.minutes,
      product: a.product,
    }));
  here.edibles = blocked.has("consume")
    ? []
    : [...new Set(here.edibles)].map((item) =>
        option("consume:" + item, { op: "consume", item }),
      );
  return choices;
}
