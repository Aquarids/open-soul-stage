export const interact = {
  description:
    '现实物品和出入镜用 interact。scene.here.stage 中 items 是已有物品，held 是手里拿着的，away 是离镜原因。制作、取得并展示新的物品用 {"name":"interact","operation":"make","item":"物品名","description":"外观、容器、手持方式、合适的工具","offscreen":true}。需要去别处做时暂时离镜，自动等待制作和检视再端回来，无需轮询。可以自己主动制作。拿好后直接回应，不要重复展示。递整件、递整盘用 {"name":"interact","operation":"offer","mode":"whole","description":"保持原握法递到镜头前"}。喂食、取一部分才用 mode=portion，写清取哪个部分和工具。无需再做一份。食物饮料制作时加 consumable:true。自己实际吃喝必须调用 consume 加 id，amount 表示消耗原份的比例，喝一口可填 0.15，用完填 1。只询问、回忆、递给别人不能扣减。pick_up 加 id 仅拿现场物品，put_down 放下。自己要去做别的事情用 leave 加 description，画面保留原场景、本人离镜，之后用 return 回来。不要用 travel 带对方一起走。只有真正打算执行才提交，每次只做一件。依据回执决定下一句话，没成功不假装完成。',
  async run(ctx, call) {
    const { interaction, owner } = ctx;
    ctx.worldChanged = true;
    try {
      if (
        !interaction ||
        ![
          "make",
          "pick_up",
          "put_down",
          "offer",
          "leave",
          "return",
          "consume",
        ].includes(call.operation)
      )
        throw Error("操作不可用");
      if (ctx.here?.together === false && call.operation === "offer") {
        ctx.blocked?.add("interact:offer");
        ctx.events.push({
          type: "system",
          content: "你们还在不同的地方，暂时递不到对方手里。",
        });
        return;
      }
      const result = await interaction.run(owner, call, ctx.updateWorld);
      ctx.action = result.action;
      ctx.events.push({ type: "system", content: result.message });
    } catch (error) {
      ctx.signal.throwIfAborted();
      ctx.blocked?.add("interact:" + call.operation);
      ctx.unavailable = true;
      const reason = error?.review
        ? "视觉检视未通过：" + error.message
        : /^(需要先拿起|没有找到|穿搭已变化|缺少角色|正在准备)/.test(
              error.message,
            )
          ? error.message
          : "这次操作没有完成。";
      ctx.events.push({ type: "system", content: reason });
    } finally {
      ctx.updateWorld?.();
    }
  },
};
