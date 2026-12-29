const clean = (value, n) =>
  typeof value === "string" ? value.trim().slice(0, n) : "";
function notice(ctx, content) {
  ctx.events.push({ type: "system", content });
  ctx.worldChanged = true;
  ctx.updateWorld?.();
}
export const worldSkills = {
  posture: {
    description:
      '当 here.actor.stance 存在时，用 {"name":"posture","mode":"listen"} 选择保持的手臂姿态，可同时说话。together 双手交叠，waist 扶腰，listen 曲臂倾听，folded 交叉抱臂，think 抬手思考，excited 双手捧在胸前，offer 摊手，explain 解释，greet 亮掌挥手，relaxed 放松，auto 自然轮换。打招呼结束后可恢复 auto。',
    run(ctx, call) {
      if (!ctx.here?.actor?.stance) throw Error("还没有绑定整套姿态");
      ctx.world.posture(ctx.owner, call.mode);
      ctx.worldChanged = true;
      ctx.updateWorld?.();
    },
  },
  face: {
    description:
      '主动转身用 {"name":"face","direction":"back"}。仅当 here.canTurn，front 正对镜头、left 朝画面左边、right 朝右、back 背向镜头。看远处或窗外可以背对镜头，和对方交流、展示动作前可以先转回来。转身会结束沿路行走。',
    run(ctx, c) {
      if (!ctx.here?.canTurn || ctx.here.stage?.away || ctx.here.stage?.held)
        throw Error("无法转身");
      ctx.world.face(ctx.owner, c.direction);
      ctx.worldChanged = true;
      ctx.updateWorld?.();
    },
  },
  stroll: {
    description:
      '在 here.canStroll 的步道用 {"name":"stroll","direction":"right","seconds":12} 沿路连续散步。方向 left 或 right，秒数1至300，0表示持续到主动停下。停下用 {"name":"stroll","stop":true}。实际状态看 walkingOnRoad。',
    run(ctx, c) {
      if (c.stop) ctx.world.stopWalk(ctx.owner);
      else {
        if (!ctx.here?.canTurn || ctx.here.stage?.held || ctx.here.stage?.away)
          throw Error("先放下物品");
        ctx.world.stroll(ctx.owner, c.direction, c.seconds);
      }
      ctx.worldChanged = true;
      ctx.updateWorld?.();
    },
  },
  inspect_space: {
    description:
      '用户反馈场景比例异常、落地物悬空或走动穿过家具时，核实后用 {"name":"inspect_space"} 让天理对当前场景整体检修、试走并复查。只针对地面与空间关系。单个挂件用 diagnose_prop。',
    async run(ctx) {
      if (!ctx.learningRequest || !ctx.here?.together)
        throw Error("需要当前场景反馈");
      const task = ctx.world.inspectSpace(ctx.owner);
      ctx.updateWorld?.();
      notice(ctx, await task);
    },
  },
  diagnose_prop: {
    description:
      '对话反馈场景独立物件错位、悬空或裁边时，想先核实时单独调用 {"name":"diagnose_prop","uid":"here.objects中物件uid"}，天理会检视真实物件、修改定位程序并回放。仅限可检修物件。不可用它处理角色身体或衣服。',
    async run(ctx, c) {
      if (!ctx.learningRequest || !ctx.here?.together)
        throw Error("需要对话反馈");
      const scene = ctx.world.snapshot(ctx.owner);
      const task = ctx.world.checkProp(ctx.owner, {
        op: "engineer",
        location: scene.location,
        revision: scene.place.revision,
        uid: c.uid,
      });
      ctx.updateWorld?.();
      try {
        notice(ctx, await task);
      } finally {
        ctx.updateWorld?.();
      }
    },
  },
  furniture: {
    description:
      '决定添置家具、摆件、灯具或户外陈设，先查 here.availableProps，已有合适物件用 arrange.add。缺少或需要新款时像购物一样单独调用 {"name":"furniture","operation":"buy","item":"物件名","description":"材质、外观、和墙面或其他物件的位置关系","orientation":"朝向"}。把旧物换成另一款、换更大或更小的物件时只提交 {"name":"furniture","operation":"replace","uid":"旧物件uid","item":"新物件名","description":"相对旧款的尺寸、款式、位置要求"}，由天理对比新旧款并在到货时一次性替换，禁止提前移除旧物。只调现有物件大小用 arrange 的 size 和 height，无需购买。需要旋转已摆的物件或改朝向用 {"name":"furniture","operation":"turn","uid":"here.objects中的uid","orientation":"背靠哪一面墙，朝向哪里"}。可给 x,y,height（相对完整底图），优先遵守 here.viewport；看 cropped 和 visiblePercent 判断用户画面是否裁边。只移位置不用购买。家具不能用手持 interact 代替。here.pendingFurniture 是已下单尚未到货的物件，不要重复下单，等到货确认再说已摆好。不要提模型或绘制流程。',
    async run(ctx, c) {
      const task = ctx.world.furniture.run(
        ctx.owner,
        c,
        ctx.here?.viewport,
        ctx.signal,
      );
      ctx.updateWorld?.();
      try {
        notice(ctx, await task);
      } finally {
        ctx.updateWorld?.();
      }
    },
  },
  arrange: {
    description:
      '实际布置所在场景用 {"name":"arrange","op":"toggle","uid":"物件uid"} 开关灯，on 布尔值指定开关；move 给 x,y 为相对左上角0到1的底部中心；add 从 here.availableProps 选 index 添加；remove 用 uid 移除；depth 加 depth 为 front 或 back 调整遮挡。多件混合布置只用一个 {"name":"arrange","edits":[{"op":"move","uid":"物件uid","x":0.15,"y":0.8},{"op":"remove","uid":"另一物件uid"}]}，add 可带 x,y。改朝向或缺物件时另用 furniture，不可虚构 index。物件见 here.objects，桌上灯随桌移动。仅操作已有素材，遵循自己的意愿，操作后看现场状态。',
    run(ctx, c) {
      const scene = ctx.world.snapshot(ctx.owner);
      const edits =
        c.edits ??
        (Array.isArray(c.moves)
          ? c.moves.map((m) => ({ ...m, op: "move" }))
          : [c]);
      const viewport = ctx.here?.viewport;
      if (viewport && Array.isArray(edits)) {
        const [l, t, r, b] = viewport;
        for (const edit of edits) {
          if (
            edit?.op !== "move" ||
            !Number.isFinite(edit.x) ||
            !Number.isFinite(edit.y)
          )
            continue;
          const obj = ctx.here.objects?.find((o) => o.uid === edit.uid);
          if (!obj?.width || !obj.height) continue;
          const half = obj.width / 2 + 0.008;
          if (r - l > 2 * half)
            edit.x = Math.min(r - half, Math.max(l + half, edit.x));
          if (b - t > obj.height + 0.016)
            edit.y = Math.min(
              b - 0.008,
              Math.max(t + obj.height + 0.008, edit.y),
            );
        }
      }
      ctx.world.editObjects(ctx.owner, scene.location, edits);
      ctx.worldChanged = true;
      ctx.updateWorld?.();
    },
  },
  rejoin: {
    description:
      '决定去对方身边、出来见对方或回到镜头时，单独用 {"name":"rejoin"}。它会前往对方当前所在的已有地点并结束离镜，不会把对方拉过来。走路动画、说话、换装均不能完成会合。只有 here.visibleToUser 为真才算见面。可以拒绝或暂缓。',
    async run(ctx) {
      if (!ctx.world?.rejoin || ctx.interaction?.snapshot(ctx.owner)?.phase)
        throw Error("暂时无法会合");
      const place = ctx.system
        ? await ctx.system.dispatch(ctx.owner, {
            type: "rejoin",
            signal: ctx.signal,
          })
        : ctx.world.rejoin(ctx.owner);
      const actual = ctx.world.snapshot(ctx.owner);
      if (actual.viewer || ctx.interaction?.snapshot(ctx.owner)?.away)
        throw Error("还没见面");
      ctx.action = "stage:return";
      notice(ctx, "已回到对方身边 · " + place);
    },
  },
  walk_to: {
    description:
      '在当前场景里实际走动用 {"name":"walk_to","target":"window"}，window 先转身再走到窗边，背向镜头停留看向外面，适合看雨；center 走回来，near 走近对方，far 走向场景深处，left 或 right 走向一侧并停留在该朝向，之后用 face 改变朝向。只有当前地点有窗户才去窗边。可以同时说话。',
    run(ctx, call) {
      const target = call.target;
      if (
        !Object.hasOwn(ctx.here?.shared?.standing?.available ?? {}, target) &&
        !["window", "center", "left", "right", "near", "far"].includes(target)
      )
        return;
      if (
        target === "window" &&
        (ctx.here?.canSeeWindow === false ||
          !ctx.world?.snapshot(ctx.owner)?.place.windows.length)
      ) {
        ctx.events.push({ type: "system", content: "这里没有能走到的窗户。" });
        ctx.unavailable = true;
        return;
      }
      if (ctx.world?.walkTo) {
        ctx.world.walkTo(ctx.owner, target);
        ctx.worldChanged = true;
        ctx.updateWorld?.();
      } else ctx.world?.stopWalk?.(ctx.owner);
      ctx.action = "walk:" + target;
    },
  },
  travel: {
    description:
      '想出门、换地方或回家时可主动用 {"name":"travel","place":"湖畔公园","description":"地点、时间、环境和想站的位置"}。地点不存在时主动设计，prepareOnly:true 只绘制入库。已有地点沿用原名，回家填家。去当前房间的窗边或回到房间中央用 walk_to，不要画新场景。新场景后台绘制，会产生费用。未绘制好时不要说已经抵达。',
    async run(ctx, call) {
      const destination = clean(call.place, 44);
      const place =
        destination === "客厅" &&
        !ctx.world
          ?.snapshot(ctx.owner)
          ?.locations?.some((l) => l.name === destination)
          ? "家"
          : destination;
      if (!place || !ctx.world)
        return notice(ctx, "未能安排场景，请确认地点名称。");
      if (
        ["窗边", "窗前", "窗户前", "窗旁", "窗户旁", "窗台边"].includes(place)
      )
        return worldSkills.walk_to.run(ctx, { target: "window" });
      const result = ctx.system
        ? await ctx.system.dispatch(ctx.owner, {
            type: "travel",
            place,
            description: clean(call.description, 360),
            prepareOnly: call.prepareOnly === true,
            signal: ctx.signal,
          })
        : ctx.world.travel(
            ctx.owner,
            place,
            clean(call.description, 360),
            call.prepareOnly === true,
          );
      const pending = ctx.world.pendingScene?.(ctx.owner);
      if (!pending) return notice(ctx, result);
      ctx.updateWorld?.();
      try {
        const final = await pending;
        ctx.signal.throwIfAborted();
        if (ctx.world.snapshot(ctx.owner).job?.error) ctx.unavailable = true;
        notice(ctx, final || result);
      } finally {
        ctx.updateWorld?.();
      }
    },
  },
  moon: {
    description:
      '当对方明确希望布置一轮满月、且你也想这么做时，夜晚用 {"name":"moon","full":true} 临时布置十分钟，false 恢复自然月相。普通观察不触发。不会改变日期。',
    run(ctx, call) {
      if (ctx.world?.moon && typeof call.full === "boolean")
        notice(ctx, ctx.world.moon(ctx.owner, call.full));
    },
  },
  local_weather: {
    lookup: true,
    description:
      '查询真实天气、冷暖、体感或温度变化时用 {"name":"local_weather"}，默认查当前世界设定的天气城市，未设置时询问城市，不要根据老家或时区猜测。查别的城市时有已知 cityId 就传数字 ID，否则用 city 搜索城市名称，不传私人内容。若返回同名候选，核对国家地区再用 cityId 查询，不猜测。查询不改变场景，stale 为旧数据，不能声称是实时气温。',
    async run(ctx, call) {
      try {
        return await ctx.world.queryWeather(ctx.owner, call.cityId, call.city);
      } catch {
        return {
          error:
            !call.city && !ctx.world?.snapshot?.(ctx.owner)?.currentCity
              ? "当前位置未设置，请询问城市，不能猜测。"
              : "暂时无法核实当地天气，不能用场景天气替代。",
        };
      }
    },
  },
  weather: {
    description:
      '跟随当地天气时不要调用此技能修改实况。只有打算改变整个世界的天气时才用 {"name":"weather","kind":"rain"}，候选见 weatherChoices，auto 恢复随机天气。所有居民和场景都会感知变化，真实天气用 local_weather 查询。',
    async run(ctx, call) {
      if (ctx.world?.snapshot?.(ctx.owner)?.local)
        return notice(ctx, "当前跟随当地天气。");
      if (ctx.world)
        notice(
          ctx,
          ctx.system
            ? await ctx.system.dispatch(ctx.owner, {
                type: "actorWeather",
                kind: call.kind,
                signal: ctx.signal,
              })
            : ctx.world.weather(ctx.owner, call.kind),
        );
    },
  },
  effect: {
    description:
      '有特别的气氛或想象时才用 {"name":"effect","description":"想看到怎样的光或粒子"}。管理模型编排短时效果，不要频繁使用。',
    async run(ctx, call) {
      const brief = clean(call.description, 200);
      if (!brief || !ctx.world) return;
      try {
        await ctx.world.effect(ctx.owner, brief, ctx.signal);
        ctx.worldChanged = true;
        ctx.updateWorld?.();
      } catch {
        ctx.signal.throwIfAborted();
        notice(ctx, "没能生成这次特效。");
      }
    },
  },
};
