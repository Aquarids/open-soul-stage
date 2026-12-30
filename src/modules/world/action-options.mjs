import { activityMode } from "./activity.mjs";
import { workOptions } from "./work.mjs";
export function actionOptions(here, current, active, self) {
  const choices = workOptions(here.work);
  const blocked = new Set(here.realm.blockedActions);
  function option(key, action) {
    let id = key;
    for (let i = 2; choices.has(id); i++) id = key + "#" + i;
    choices.set(id, action);
    return id;
  }
  for (const row of here.sources ?? [])
    option(row.op, { op: "acquire", target: row.op });
  const stock = here.work.items.filter((v) => v.location === "bag");
  function itemOption(prefix, collection, item, action) {
    const duplicate = collection.some(
      (v) => v.name === item.name && v.id !== item.id,
    );
    const label = duplicate ? item.name + "#" + item.id : item.name;
    return option(prefix + label, {
      ...action,
      item: item.name,
      itemId: item.id,
    });
  }
  if (self && stock.length && !blocked.has("give")) {
    for (const peer of here.residents) {
      if (peer.id !== self && peer.nearby && !peer.asleep)
        peer.gifts = stock.map((item) =>
          itemOption("give:" + peer.name + ":", stock, item, {
            op: "give",
            target: peer.id,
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
      for (const item of stock)
        actions.push(
          itemOption("place:" + o.uid + ":", stock, item, {
            op: "place_item",
            target: o.uid,
          }),
        );
    if (o.canTake)
      for (const item of o.placed)
        actions.push(
          itemOption("take:" + o.uid + ":", o.placed, item, {
            op: "take_item",
            target: o.uid,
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
      mode: activityMode(a),
      product: a.product,
    }));
  here.edibles = blocked.has("consume")
    ? []
    : stock
        .filter((v) => here.edibles.includes(v.name))
        .map((item) => itemOption("consume:", stock, item, { op: "consume" }));
  return choices;
}
