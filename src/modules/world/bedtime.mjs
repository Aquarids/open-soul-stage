import { readFileSync } from "node:fs";
import { checkedImage } from "../../adapters/models/images.mjs";
import { bedroom } from "./design.mjs";

export function sleepArt(
  db,
  models,
  room = () => readFileSync("dist/stage/bedroom.png"),
) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS sleep_art(owner TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, version TEXT NOT NULL,mime TEXT NOT NULL,image BLOB NOT NULL)",
  );
  const jobs = new Map(),
    failed = new Set();
  const version = (id) =>
    db.prepare("SELECT version FROM avatar_models WHERE profile=?").get(id)
      ?.version;
  const get = (id, v) =>
    db
      .prepare("SELECT mime,image FROM sleep_art WHERE owner=? AND version=?")
      .get(id, v);
  const ready = (id, v) =>
    !!db
      .prepare("SELECT 1 FROM sleep_art WHERE owner=? AND version=?")
      .get(id, v);
  async function make(id, v) {
    const ref = db
      .prepare(
        "SELECT r.image FROM avatar_refs r JOIN avatar_workspace w ON w.profile=r.profile AND w.model_ref=r.id WHERE w.profile=?",
      )
      .get(id)?.image;
    const draw = models.image.sceneClient(),
      review = models.vision.client();
    if (!ref || !draw || !review) throw Error("missing reference or service");
    const bed = "data:image/png;base64," + room().toString("base64");
    const image = await draw(
      "保持第一张卧室的横版构图、床、窗户和灯光不变。第二张的同一个人侧躺熟睡，头靠画面左侧枕头，闭眼，头发自然铺开，睡衣，肩以下全部盖好星星被子，只有一人。不画站姿、文字或月亮。",
      [bed, ref],
    );
    const { type, bytes } = checkedImage(image);
    const result = await review.submit("review_art", [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: "第一张为角色，第二张为睡眠场景。仅当同一角色单人闭眼躺在床上盖好被子、头靠左侧枕头、无明显畸形、右上仍是窗户时将 ok 设为 true，否则设为 false。",
          },
          ...[ref, image].map((url) => ({
            type: "image_url",
            image_url: { url },
          })),
        ],
      },
    ]);
    if (result.ok !== true || version(id) !== v)
      throw Error("sleep review failed");
    db.prepare("INSERT OR REPLACE INTO sleep_art VALUES(?,?,?,?)").run(
      id,
      v,
      type,
      bytes,
    );
  }
  function prepare(id) {
    const v = version(id);
    if (!v || ready(id, v) || failed.has(id)) return;
    if (jobs.has(id)) return jobs.get(id);
    const job = make(id, v)
      .catch(() => {
        failed.add(id);
        console.warn("[sleep] bedroom portrait unavailable", id);
      })
      .finally(() => jobs.delete(id));
    jobs.set(id, job);
    return job;
  }
  return {
    prepare,
    retry(id) {
      failed.delete(id);
      return prepare(id);
    },
    image: (id) => get(id, version(id)),
    view(id, world) {
      const v = version(id),
        has = v && ready(id, v);
      return {
        ...world,
        location: "bedroom",
        place: world.location === "bedroom" ? world.place : bedroom,
        viewer: null,
        actorPlace: undefined,
        stage: undefined,
        idle: "still",
        sleepImage: !!has,
        sleepPending: jobs.has(id),
      };
    },
  };
}
