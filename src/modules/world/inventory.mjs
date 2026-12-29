const food =
  /饭|面条|面包|汤面|拉面|饺|包子|蛋|奶|可可|茶|咖啡|果汁|矿泉水|杯水|汽水|饮料|可乐|甜品|饼|糖果|水果|苹果|桃子|葡萄|草莓|西瓜|米粥|火锅|寿司|牛排|鸡肉|沙拉|三明治|披萨|冰淇淋|点心|薯片|巧克力|零食|果冻|酸梅汤|啤酒|红酒|餐食|盖浇|米粉|馄饨/;
export function portion(name) {
  if (
    /水杯|杯子|空杯|茶几|奶瓶|水壶|茶壶|咖啡机|餐具|玩偶|模型|挂饰|抱枕/.test(
      name,
    )
  )
    return;
  if (
    /白水|开水|清水|饮用水|矿泉水|杯水|茶$|果汁|咖啡|牛奶|可乐|汽水|奶昔|饮料|糖水|可可|酸梅汤/.test(
      name,
    )
  )
    return "drink";
  if (
    /饭|粥|汤面|炒面|拌面|拉面|春面|面条|馄饨|饺子|餐食|三明治|米粉|套餐|牛排|汉堡|沙拉|寿司/.test(
      name,
    )
  )
    return "meal";
  if (foodName(name) || /可颂|布丁|豆花|烤串|甜点|蛋糕|点心/.test(name))
    return "snack";
}
export function foodName(name) {
  return (
    food.test(name) &&
    !/(杯子|茶几|餐桌|饭桌|水壶|咖啡机|茶壶|餐具|空杯|玩偶|模型|挂饰|抱枕)$/.test(
      name,
    )
  );
}
export function inventory(db, options) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS stage_stock(owner TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,art TEXT PRIMARY KEY REFERENCES stage_art(id) ON DELETE CASCADE,location TEXT NOT NULL,remaining REAL NOT NULL,consumable INTEGER NOT NULL,updated INTEGER NOT NULL)`,
  );
  const now = options.now ?? Date.now;
  const location = (owner) => options.location?.(owner) ?? "home";
  const register = (owner, id, name, consumable = false) =>
    db
      .prepare("INSERT OR IGNORE INTO stage_stock VALUES(?,?,?,?,?,?)")
      .run(
        owner,
        id,
        location(owner),
        1,
        Number(consumable || foodName(name)),
        now(),
      );
  const list = db.prepare(
    "SELECT a.id,a.name,a.costume,s.remaining,s.consumable,s.location FROM stage_art a LEFT JOIN stage_stock s ON s.art=a.id WHERE a.owner=? AND a.kind='carry' ORDER BY a.created DESC",
  );
  function view(owner, costume, held) {
    const here = location(owner),
      conditions = options.conditions?.(owner) ?? {};
    const items = [],
      absent = new Set();
    for (const row of list.all(owner)) {
      const consumable =
        row.consumable == null ? foodName(row.name) : !!row.consumable;
      const holding = held === row.id;
      if (
        row.costume !== costume ||
        row.remaining === 0 ||
        conditions[row.id] === 0 ||
        (!holding && (row.location ? row.location !== here : consumable))
      ) {
        if (consumable) absent.add(row.name);
        continue;
      }
      items.push({
        id: row.id,
        name: row.name,
        consumable,
        remaining: row.remaining ?? 1,
      });
    }
    for (const item of items) absent.delete(item.name);
    return { items, absent: [...absent] };
  }
  function consume(owner, item, amount = 1) {
    if (
      !item?.consumable ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 1
    )
      throw Error("没有这份可食用的物品");
    register(owner, item.id, item.name, true);
    const result = db
      .prepare(
        "UPDATE stage_stock SET remaining=round(max(0,remaining-?),4),updated=? WHERE owner=? AND art=? AND remaining>0 RETURNING remaining",
      )
      .get(amount, now(), owner, item.id);
    if (!result) throw Error("物品已用完");
    if (!result.remaining)
      db.prepare(
        "UPDATE stage_presence SET held=NULL WHERE owner=? AND held=?",
      ).run(owner, item.id);
    options.onConsume?.(
      owner,
      item.name,
      Math.min(item.remaining ?? 1, amount),
    );
    return result.remaining;
  }
  function putDown(owner, id) {
    if (id)
      db.prepare(
        "UPDATE stage_stock SET location=?,updated=? WHERE owner=? AND art=?",
      ).run(location(owner), now(), owner, id);
  }
  return { register, view, consume, putDown };
}
