import { receipt } from "../../adapters/models/tools.mjs";
import { decisionTools, decisionFromCalls } from "./tools.mjs";
import { ToolError } from "../../adapters/models/tools.mjs";
import { groundActivity } from "./activity.mjs";
import { groundDecision, groundWardrobe } from "./grounding.mjs";
import {
  localImpression,
  attentionCue,
  topicFeeling,
} from "../../modules/behavior/familiarity.mjs";
import { skills as coreSkills } from "../../skills/conversation/index.mjs";
import { characterTools } from "../../modules/workshop/discovery.mjs";
import { modelFailure, retryDelay, recoveryPrompt } from "./recovery.mjs";
import {
  timeContext,
  staleBedtime,
} from "../../modules/behavior/time-context.mjs";
import { planProjects, schedule } from "./orchestration.mjs";
import { executePlan } from "./execution.mjs";
import { commitSleep, assessStep, verifyGoal } from "./receipts.mjs";
import { reconcileGoal } from "../../modules/behavior/goals.mjs";
import { worn, contradictsOutfit } from "../../modules/behavior/present.mjs";
import {
  respectChoice,
  requiresJudgment,
  heldBack,
  proposalGate,
} from "../../modules/behavior/judgment.mjs";
import {
  backstage,
  personalLibrary,
  publicStage,
  wardrobeView,
} from "../../modules/behavior/roleplay.mjs";
import { calendarQuestion } from "../../skills/time/calendar.mjs";
import { reportedAreas } from "../../skills/avatar/calibrate.mjs";
import { bounded } from "../../core/interaction/bounded.mjs";
import { taskInbox } from "./tasks.mjs";
import { sharedVideos } from "../../adapters/video/sources.mjs";
import { checkInitiative } from "../../modules/behavior/initiative.mjs";
import { directReminder } from "../../skills/conversation/notebook.mjs";
import { surroundings } from "../../modules/world/surroundings.mjs";
import { countSpeech, fitLines } from "../../modules/behavior/speech-limit.mjs";
import { reflex, publicBubble } from "../../modules/behavior/reflex.mjs";
import { preferredIdle } from "../../modules/memory/reflection.mjs";
import { perceive, appraise, settle } from "../../modules/behavior/affect.mjs";
import { speakerState } from "../../skills/conversation/speaker.mjs";
import { conversation } from "../../modules/behavior/chat.mjs";
import {
  evaluateBond,
  relationship,
} from "../../modules/behavior/relationship.mjs";

import { DecisionError, correctionFor, parseTurn } from "./decision.mjs";
function wardrobeFor(services, id, world) {
  if (world?.dimension === "3d" && world.form !== "2d")
    return services.world?.spatialWardrobe?.(id);
  return services.studio?.catalog(id);
}
function reactTo(
  store,
  services,
  profile,
  message,
  signal,
  sensation,
  peer = "user",
) {
  const id = profile.id;
  return reflex(
    services.reflex?.(),
    message,
    signal,
    peer === "user" ? store.bond?.(id)?.stage : undefined,
    (input) => services.growth?.policy?.(id, "reflex", input),
    services.memory?.outlook?.(id, [peer]),
    {
      sensation,
      temperament: profile.personality?.description,
      interests: profile.life?.interests,
      peer,
    },
  );
}
export async function stepAgent(
  client,
  profile,
  history,
  event,
  services,
  signal,
) {
  const cognition = services.memory?.cognition?.(profile.id);
  if (cognition?.required) {
    const turn = await services.memory.decideRest(
      profile.id,
      profile,
      client,
      signal,
      event.message,
      cognition,
    );
    if (turn.speech && event.voice !== false && services.voice) {
      const ctx = { events: turn.events, voice: () => services.voice(profile) };
      await executePlan(
        { calls: [{ name: "speak", text: turn.speech }] },
        ctx,
        signal,
        12000,
      );
      turn.audio = ctx.audio;
    }
    return turn;
  }
  const workshop = services.growth?.workshop;
  const runtime = workshop?.runtime;
  const { skills, search } = characterTools(
    services,
    await workshop?.skills(profile.id),
    profile.id,
  );
  let matches = [];
  const context = () => ({
    ...world,
    items:
      world?.dimension === "3d"
        ? []
        : services.interaction?.snapshot(profile.id)?.items,
  });
  const hook = (event, extra) =>
    runtime?.fire(profile.id, event, "character", context(), extra);

  const models = services.models?.();

  const affect = event.affect ?? settle();
  let world = event.scene?.world ?? services.world?.snapshot?.(profile.id);
  let here = surroundings(world, event);
  if (models)
    here.models = Object.fromEntries(
      Object.entries(models).map(([k, v]) => [k, v.available]),
    );
  const rest = services.memory?.lastRest?.(profile.id);
  const temporal = timeContext(history, event, world?.clock, rest);
  history = temporal.rows;
  const limit = services.settings?.().bondLimit ?? 3;
  const state =
    services.readBond?.(profile.id, limit) ?? relationship(0, limit);
  const canUpdate =
    limit > 0 &&
    (event.live ? !!event.bondSource : !!event.message && !event.wake);
  here.relationship = { ...state, canUpdate };
  const report =
    !event.scene || event.scene.fresh
      ? (event.videoInput ?? event.message ?? "")
      : "";
  const areas = reportedAreas(report);
  if (services.storeChoices) {
    here.previousChoices = services.storeChoices.recent(profile.id);
  }
  if (world?.form !== "3d" && services.calibration && areas.length)
    here.repairRequest = areas;
  if (services.calendar) {
    const today = services.calendar.read(profile.id, {
      list: /生日|纪念日/.test(report),
    });
    if (
      calendarQuestion(report) ||
      today.festivals.length ||
      today.special.length ||
      today.term ||
      today.userBirthdayToday
    )
      here.calendar = today;
  }
  const videoPages = sharedVideos(event.videoInput ?? event.message ?? "");
  const freshVideo = !!event.mediaSet?.video || videoPages.length > 0;
  if (
    !videoPages.length &&
    !event.mediaSet?.video &&
    /(?:刚才|上个|这个|那个|上一个|继续|再看|视频|第.{1,6}秒)/.test(
      event.message ?? "",
    )
  ) {
    for (const row of history.slice(-12).reverse()) {
      if (row.role !== "user") continue;
      videoPages.push(...sharedVideos(row.content));
      if (videoPages.length) break;
    }
  }
  if (videoPages.length || event.mediaSet?.video)
    here.video = { links: videoPages, attached: !!event.mediaSet?.video };

  const freshStart = temporal.separated && event.scene?.autonomous;
  const quiet =
    event.scene?.autonomous && !event.scene.fresh && !event.scene.pendingGoal;
  runtime?.pulse(profile.id, context());
  hook("beforeRecall");
  const memories = freshStart
    ? []
    : services.memory?.recall(
        profile.id,
        [
          event.message,
          ...(event.scene?.due ?? []).map((note) => note.task),
          here.place,
        ]
          .filter(Boolean)
          .join(" "),
        true,
      );
  hook("afterRecall");
  const messages = [];
  let issue;
  if (event.recovery) {
    if (event.recovery.previous)
      messages.push({
        role: "user",
        content: recoveryPrompt(event.recovery.previous),
      });
    messages.push({ role: "user", content: recoveryPrompt(event.recovery) });
  }
  let catalog;
  const facts = {
    cognition,
    development: services.memory?.outlook?.(
      profile.id,
      null,
      event.message ?? "",
    ),
    models: here.models,
    relationship: here.relationship,
    calendar: here.calendar,
    video: here.video,
    previousChoices: temporal.separated
      ? undefined
      : here.previousChoices?.filter((row) => !rest || row.at >= rest.until),
    timeline: temporal.timeline,
    unavailableItems:
      world?.dimension === "3d"
        ? undefined
        : services.interaction?.absent?.(profile.id)?.slice(0, 8),
    repairRequest: here.repairRequest,
  };
  function refresh() {
    world = services.world?.snapshot?.(profile.id) ?? event.scene?.world;
    catalog = wardrobeFor(services, profile.id, world);
    hook("beforeThink");
    const addonState = runtime?.view(profile.id, "character");
    matches = search(
      [
        event.message,
        event.recovery?.skill,
        ...(addonState?.senses ?? []).map((s) => s.id),
        event.scene?.pendingGoal?.target,
        ...(event.scene?.due ?? []).map((t) => t.task),
        ...Object.keys(event.mediaSet ?? {}).map(
          (k) => ({ sight: "图片", hearing: "录音", video: "视频" })[k],
        ),
      ]
        .filter(Boolean)
        .join(" "),
    );

    if (event.scene?.autonomous && facts.development) {
      const interests = facts.development.traits
        .filter((t) => t.strength >= 2)
        .map((t) => t.name + " " + t.practice)
        .join(" ");
      if (interests)
        for (const skill of search(interests).slice(0, 2))
          if (!matches.some((m) => m.id === skill.id)) matches.push(skill);
    }
    if (skills.use_object && !matches.some((m) => m.id === "use_object"))
      matches.push({
        id: "use_object",
        native: true,
        usage: skills.use_object.description,
      });
    if (
      world?.dimension === "3d" &&
      skills.walk_to &&
      !matches.some((m) => m.id === "walk_to")
    )
      matches.push({
        id: "walk_to",
        native: true,
        usage: skills.walk_to.description,
      });
    const invited =
      (event.scene?.fresh ?? true) && event.invitedAddon
        ? workshop
            ?.available(profile.id)
            .find((m) => m.id === event.invitedAddon)
        : undefined;
    if (invited) {
      const target = invited.builtin
        ? invited.entry
        : invited.entry === "activity"
          ? "activity"
          : invited.id;
      const candidate = invited.builtin
        ? {
            id: target,
            native: true,
            title: invited.name,
            usage: invited.description,
          }
        : workshop
            .discoverable("character", profile.id)
            .find((m) => m.id === target);
      if (candidate)
        matches = [candidate, ...matches.filter((m) => m.id !== target)].slice(
          0,
          5,
        );
    }
    const session = workshop?.sessions?.focus(profile.id);
    if (session?.options) {
      const policy = services.growth.policy?.(profile.id, "activity", {
        id: session.id,
        turn: session.turn,
        count: session.count,
        wins: session.score[2],
        losses: session.score[1],
        draws: session.score[3],
        energy: affect.energy,
        tension: affect.tension,
      });
      session.style = policy?.style;
      if (policy?.breadth && policy.breadth < session.options.length)
        session.options = [
          ...session.options.slice(0, Math.floor(policy.breadth) - 1),
          session.options.at(-1),
        ];
    }
    const activities = workshop?.sessions
      ?.list(profile.id)
      .filter((a) =>
        invited?.entry === "activity"
          ? a.id === invited.id
          : a.keywords.some((k) => event.message?.includes(k)) ||
            event.message?.includes(a.name),
      )
      .slice(0, 3);
    if (
      skills.activity &&
      (session || activities?.length) &&
      !matches.some((m) => m.id === "activity")
    )
      matches.push({
        id: "activity",
        native: true,
        usage: skills.activity.description,
      });
    here = {
      ...surroundings(world, event),
      daily: world?.shared
        ? services.community?.daily?.(profile.id)
        : undefined,
      ...facts,
      invitedSkill: invited
        ? { id: invited.id, name: invited.name, entry: invited.entry }
        : undefined,
      activity: session,
      activities: activities?.length ? activities : undefined,
      stage:
        world?.dimension === "3d"
          ? undefined
          : publicStage(services.interaction?.snapshot(profile.id)),
      learned: matches.filter((x) => !x.native),
      senses: addonState?.senses,
      conditions: Object.entries(addonState?.conditions ?? {})
        .filter(([, v]) => v < 95)
        .slice(0, 6),
      learnedHints: services.growth?.hints(profile.id, world),
      pendingFurniture:
        world?.dimension === "3d"
          ? undefined
          : services.world?.furniture?.pending?.(profile.id),
      outfit: worn(catalog),
    };
    if (world?.place) here.visibleToUser = !world.viewer && !here.stage?.away;
    const now = world?.clock?.now ?? Date.now();
    const topic =
      !freshStart &&
      !event.live &&
      event.message &&
      topicFeeling(
        event.message,
        history
          .filter((r) => r.role === "assistant" && r.content_type === "text")
          .map((r) => ({ text: r.content, at: r.created_at, shared: true })),
        now,
        profile,
        [profile.identity?.name],
      );
    here.attention = attentionCue(affect, profile, here, now, topic);
    ctx.here = here;
    ctx.timeZone = world?.clock?.zone ?? event.timeZone;
    ctx.sense =
      event.sense && !world?.viewer
        ? (kind, signal) => event.sense(kind, signal, world?.location)
        : undefined;
  }
  const prompt = () =>
    conversation(
      profile,
      quiet || freshStart ? [] : history,
      event.message,
      world ? !!world.lightsOff : event.night,
      Array.isArray(event.recent)
        ? event.recent.filter(
            (row) =>
              temporal.afterRest(row) &&
              (!temporal.separated ||
                row.created_at >=
                  (world?.clock?.now ?? Date.now()) - 30 * 60000),
          )
        : undefined,
      affect,
      speakerState(event.speaker),
      event.scene
        ? {
            ...event.scene,
            wardrobe: event.scene.wardrobe?.map(wardrobeView),
            here,
            world: world?.place
              ? {
                  dimension: world.dimension,
                  form: world.form,
                  wearing: world.wearing,
                  location: world.location,
                  locations: world.locations,
                  weather: world.weather,
                  place: {
                    name: world.place.name,
                    indoor: world.place.indoor,
                    walk: world.place.walk,
                    windows: world.place.windows,
                  },
                  idle: world.idle,
                  job: world.job
                    ? { name: world.job.name, available: false }
                    : null,
                }
              : world,
          }
        : undefined,
      services.studio
        ? {
            ...(catalog ? personalLibrary(catalog) : {}),
            media: Object.keys(event.mediaSet ?? {}),
          }
        : undefined,
      event.scene ? undefined : here,
      memories,
    );
  const mediaTools = services.screen?.wrap(profile.id) ?? services;
  const ctx = {
    ...services,
    skills,
    search: mediaTools.search,
    watchVideo: skills.watch_video ? mediaTools.watchVideo : undefined,
    updateWorld: () => event.push?.({ type: "world" }),
    owner: profile.id,
    report,
    learningRequest:
      !event.wake && !event.scene?.autonomous && !!event.message?.trim(),
    blocked: event.blocked,
    processingReminder: event.scene?.processingReminder,
    media: event.mediaSet,
    videoPages,
    here,
    sense:
      event.sense && !world?.viewer
        ? (kind, signal) => event.sense(kind, signal, world?.location)
        : undefined,
    muted: event.voice === false,
    vocal: profile.identity?.gender === "男" ? "male" : "female",
    affect,
    night: world ? !!world.lightsOff : event.night,
    voice: event.voice === false ? undefined : () => services.voice?.(profile),
    signal,
    events: [],
    action: "idle",
    timeZone: world?.clock?.zone ?? event.timeZone,
  };
  const used = event.used ?? new Set();
  let choice, belief, support, bond, goal;
  let wait = true,
    performed = [],
    changes,
    followups = [],
    stopReason = "tool_limit";
  const discovered = new Set();
  let checked = false,
    redirected = false;
  for (let round = 0; round < 3; round++) {
    signal.throwIfAborted();
    if (round > 0) event.progress?.("thinking");
    let nativeCalls,
      raw,
      decisionPhase = "context";
    try {
      refresh();
      const input = prompt();
      if (
        messages.length &&
        here.outfit &&
        messages.at(-1)?.purpose !== "repair"
      )
        input.push(...messages.map(({ purpose, ...message }) => message), {
          role: "user",
          content: "【当前现场更新】" + JSON.stringify(here),
        });
      else input.push(...messages.map(({ purpose, ...message }) => message));
      decisionPhase = "model";
      nativeCalls = await client.tools(
        input,
        decisionTools(skills, matches, discovered, here, round),
        signal,
      );
      raw = decisionFromCalls(nativeCalls);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof ToolError) {
        console.warn("[agent-tools]", profile.id, {
          round: round + 1,
          code: error.code,
          tool: error.toolName,
        });
        if (round < 2) {
          messages.push({
            role: "user",
            purpose: "repair",
            content:
              error.toolName === "find_item"
                ? "查物品必须有 query，填一个具体物品名。已有来源可直接从 daily.sources 选 op 交给 daily_life，不必重新查。"
                : "上一步未执行。请直接调用可用工具，参数按工具定义填写。说话调用 speak，等待调用 wait，不要在正文里模拟调用。",
          });
          continue;
        }
        issue = { reason: error.code, retry: false };
      } else if (decisionPhase === "model") issue = modelFailure(error);
      console.warn("[agent-error]", profile.id, {
        decisionPhase,
        round: round + 1,
        kind: error?.constructor?.name,
        reason: issue?.reason,
        status: issue?.status,
      });
      if (!event.live) throw error;
      ctx.events.push({
        type: "system",
        content:
          decisionPhase === "model"
            ? "模型暂时无法回应（" + issue.reason + "）。"
            : "暂时无法读取当前状态，请重试。",
      });
      stopReason = decisionPhase === "model" ? "model_error" : "context_error";
      break;
    }
    let turn;
    try {
      decisionPhase = "parse";
      if (
        event.scene?.continuous &&
        services.continuous &&
        !services.continuous.active(profile.id)
      ) {
        stopReason = "continuous_off";
        break;
      }
      turn = parseTurn(raw, skills, (repairs) =>
        console.info("[agent-normalized]", profile.id, {
          round: round + 1,
          repairs,
        }),
      );
      decisionPhase = "state";
      const line = turn.skills.find((s) => s.name === "speak");
      const current = worn(wardrobeFor(services, profile.id, world));
      const changed = JSON.stringify(current) !== JSON.stringify(here.outfit);
      const conflict = [
        line?.text,
        ...turn.followups,
        turn.bubble,
        turn.mood,
      ].some((text) => contradictsOutfit(text, current));
      if (changed || conflict) {
        console.info(
          "[state-check]",
          profile.id,
          changed ? "wardrobe_changed" : "outfit_conflict",
          round + 1,
        );
        if (round < 2) {
          messages.push({
            role: "user",
            content:
              "【未执行】重新核对当前穿着：" +
              JSON.stringify(current) +
              "。按最新现场重新决定。保留自己的态度，别把以前穿过的衣物说成现在穿着。",
          });
          continue;
        }
        stopReason = "outfit_changed";
        break;
      }
      if ([line?.text, ...turn.followups].some(backstage)) {
        if (!redirected && round < 2) {
          redirected = true;
          messages.push({
            role: "user",
            content:
              "【未发出】不要解释操作成败，不要虚构衣柜、物品或他人替你办事。按当前穿着和自己的心情重新回应，也可以安静等待。",
          });
          continue;
        }
        turn.skills = turn.skills.filter((s) => s.name !== "speak");
        turn.followups = [];
        if (!turn.skills.length) {
          turn.skills = [{ name: "wait" }];
          turn.next = "wait";
        }
      }
      if (backstage(turn.mood)) turn.mood = "先想想别的吧。";
      decisionPhase = "judgment";
      if (requiresJudgment(turn, report)) {
        if (round < 2) {
          messages.push({
            role: "user",
            content:
              "先对照自己的性格、实际经历和当前事实，独立决定是否相信、是否愿意。请补齐 belief 和 choice；不能因为对方要求就默认同意。",
          });
          continue;
        }
        turn.choice = "later";
        turn.skills = [{ name: "wait" }];
        turn.followups = [];
      }
      respectChoice(turn);
      const retryActivity = groundActivity(turn, here, report, round);
      if (retryActivity) {
        messages.push({ role: "user", content: retryActivity });
        continue;
      }
      const missingAction =
        groundWardrobe(turn, report, catalog) ??
        groundDecision(turn, here, event.message, history);
      if (missingAction) {
        if (round < 2) {
          messages.push({
            role: "user",
            content: "【未执行】" + missingAction,
          });
          continue;
        }
        turn.skills = [{ name: "wait" }];
        turn.followups = [];
        turn.next = "wait";
      }
      if (staleBedtime(turn, event.scene, here)) {
        console.info("[time-check]", profile.id, "stale_bedtime", round + 1);
        if (!round) {
          messages.push({
            role: "user",
            content:
              "【时间已更新】上一段交谈已经结束。你现在醒着，请看当地日期与时段，决定醒来后想做什么。可以安静地 wait。",
          });
          continue;
        }
        stopReason = "stale_bedtime";
        break;
      }
      choice = turn.choice;
      belief = turn.belief;
      support = turn.support;
    } catch (error) {
      signal.throwIfAborted();
      const format = error instanceof DecisionError;
      const reason = format ? error.code : decisionPhase + "_error";
      console.warn(
        "[agent-decision]",
        profile.id,
        JSON.stringify({
          round: round + 1,
          decisionPhase,
          reason,
          tools: raw?.skills?.map((s) => s.name),
        }),
      );
      if (!event.live && (!format || round > 0))
        throw Error("invalid agent reply");
      if (!format || round === 2) {
        if (format) issue = { reason, retry: false, format: true };
        ctx.events.push({
          type: "system",
          content: format
            ? "这次回复的格式有误（" + reason + "），本步未执行。"
            : "暂时无法确认当前状态，请重试。",
        });
        stopReason = reason;
        break;
      }
      messages.push({
        role: "user",
        purpose: "repair",
        content: correctionFor(error, round === 1),
      });
      continue;
    }
    signal.throwIfAborted();
    if (
      world?.form !== "3d" &&
      services.calibration &&
      areas.length &&
      !event.projects?.has("repair_avatar") &&
      !heldBack(turn) &&
      !turn.skills.some((s) => s.name === "repair_avatar") &&
      round === 0
    ) {
      messages.push({
        role: "user",
        content:
          "这是角色显示问题反馈。需要校正时单独调用 repair_avatar，等检视结果后再回应。如果实际是在说用户本人或只需询问细节，直接说话，不宣称已经修复。",
      });
      continue;
    }
    if (services.world?.rejoin) goal = reconcileGoal(turn, event, here);
    const failed = here.stage?.lastFailure;
    const retryingOffer =
      failed &&
      ["lift", "offer", "whole"].includes(failed.kind) &&
      failed.name === here.stage.held?.name &&
      turn.skills.some(
        (s) => s.name === "interact" && s.operation === "offer",
      ) &&
      !/重试|再来|再试|重新|喂|递|端给|送到|给我吃|夹一|尝一/.test(
        event.message ?? "",
      );
    if (
      retryingOffer ||
      (event.blocked?.size &&
        turn.skills.some((s) =>
          event.blocked.has(s.name + ":" + (s.operation ?? "")),
        ))
    ) {
      if (round < 2) {
        messages.push({
          role: "user",
          content:
            "先前这个操作失败或正在处理。不要反复执行，请先用 speak 正常回应用户最新的话，或选择 wait。",
        });
        continue;
      }
      stopReason = "unavailable";
      break;
    }
    if (!turn.skills.some((s) => skills[s.name].lookup)) {
      const videoRequest =
        freshVideo &&
        skills.watch_video &&
        ctx.watchVideo &&
        !Array.from(used).some((key) => key.startsWith('["watch_video"')) &&
        turn.skills.some((s) => s.name === "speak") &&
        !heldBack(turn) &&
        (/看|视频|播放|画面|几秒|讲了|分析|总结/.test(event.message ?? "") ||
          event.mediaSet?.video ||
          /看完|看了|片中|画面里/.test(
            turn.skills.find((s) => s.name === "speak")?.text,
          ));
      const correction = videoRequest
        ? "要看对方发来的视频，请单独调用 watch_video。若你不愿意，请用 choice=decline 表明，不能虚构已看过。"
        : checkInitiative(turn, event, services);
      if (correction && !checked && round < 2) {
        checked = true;
        messages.push({
          role: "user",
          content: "【未执行的草稿】" + correction,
        });
        continue;
      }
      const project = planProjects(turn, event.projects, catalog, correction);
      if (project === "repeat") {
        if (round < 2) {
          messages.push({
            role: "user",
            content:
              "这项操作已尝试，本轮不能重复。根据回执直接用 speak 回应，或选择 wait。",
          });
          continue;
        }
        stopReason = "repeat";
        break;
      } else if (project === "none" && correction) {
        stopReason = "unconfirmed";
        ctx.events.push({
          type: "system",
          content: videoRequest
            ? "还没有读取视频画面。"
            : "这次还没有执行动作。",
        });
        break;
      }
    }
    if (typeof turn.mood === "string" && turn.mood.trim())
      ctx.events.push({
        type: "thought",
        content: turn.mood.trim().slice(0, 240),
      });
    hook("afterThink", { skill: turn.skills[0].name });
    const call = turn.skills[0];
    const phase =
      turn.skills.find((s) =>
        [
          "travel",
          "interact",
          "recall",
          "weather",
          "effect",
          "look",
          "listen",
          "watch_video",
          "change_outfit",
          "generate_action",
          "request_track",
          "search_web",
          "sing",
          "compose",
          "speak",
          "speaker",
          "calendar",
          "repair_avatar",
          "current_time",
        ].includes(s.name),
      )?.name ?? "thinking";
    event.progress?.(
      phase,
      event.thoughts === true ? turn.mood.trim().slice(0, 240) : undefined,
      publicBubble(turn.bubble),
    );
    if (turn.reflex === "release" && event.scene?.impulses?.length)
      event.release?.(event.scene.impulses.at(-1).id);
    if (skills[call.name].lookup) {
      const lookupKey = [
        "use_learned",
        "use_skill",
        "find_skill",
        "find_item",
      ].includes(call.name)
        ? JSON.stringify([
            call.name,
            call.id,
            call.number,
            call.query,
            call.request,
          ])
        : call.name === "local_weather"
          ? JSON.stringify([call.name, call.cityId ?? call.city])
          : call.name === "calendar"
            ? JSON.stringify(["calendar", call.date, call.offset, call.list])
            : call.name === "watch_video"
              ? JSON.stringify([call.name, call.index ?? 1, call.start ?? 0])
              : ["look", "listen"].includes(call.name)
                ? call.name + ":" + String(call.target ?? "default")
                : call.name;
      if (call.name === "find_item" && used.has(lookupKey) && round < 2) {
        messages.push(
          receipt(
            nativeCalls.find((c) => c.name === call.name),
            {
              sources: here.daily?.sources,
              notice:
                "已查过。可以选择已返回的来源、先出门、改找其他物品或等待。",
            },
          ),
        );
        continue;
      }
      if (used.has(lookupKey) || round === 2) {
        ctx.events.push({ type: "system", content: "本轮工具调用已暂停。" });
        break;
      }
      used.add(lookupKey);
      let result;
      try {
        const deadline = AbortSignal.any([
          signal,
          AbortSignal.timeout(services.lookupTimeout ?? 180000),
        ]);
        hook("beforeSkill", { skill: call.id ?? call.name });
        result = await bounded(
          Promise.resolve(
            skills[call.name].run({ ...ctx, signal: deadline }, call),
          ),
          deadline,
        );
        if (
          ["look", "listen", "watch_video"].includes(call.name) &&
          event.observations
        ) {
          event.observations.push({
            skill: call.name,
            place: here.place,
            target: call.target,
            observation: String(
              result?.observation ?? result?.error ?? result,
            ).slice(0, 400),
          });
        }
      } catch {
        signal.throwIfAborted();
        result = { error: "查询服务不可用" };
        ctx.events.push({
          type: "system",
          content: "查询未成功，未获得可核实的资料。",
        });
      }
      if (call.name === "find_skill" && Array.isArray(result))
        for (const item of result) if (item.native) discovered.add(item.id);
      hook("afterSkill", { skill: call.id ?? call.name });
      messages.push(
        receipt(
          nativeCalls.find((c) => c.name === call.name),
          result,
        ),
      );
      continue;
    }
    const operations = turn.skills.filter(
      (s) =>
        !["speak", "act", "express", "pose", "still", "wait"].includes(s.name),
    );
    const fingerprint = operations.length
      ? JSON.stringify(operations)
      : undefined;
    const say = turn.skills.find((s) => s.name === "speak");
    if (fingerprint && event.seen?.has(fingerprint)) {
      if (event.recovery?.skill && round < 2) {
        messages.push({
          role: "user",
          content:
            "这一步与之前失败的操作完全相同，未再次执行。核对现状后换一种做法，不可行时明确放弃或询问对方。",
        });
        continue;
      }
      if (!say || event.recovery?.skill) {
        stopReason = "repeat";
        break;
      }
      turn.skills = [say];
    }
    if (say && typeof say.text === "string") {
      const budget =
        event.scene?.remaining ?? services.settings?.().speechLimit ?? 10;
      const [first, ...rest] = fitLines([say.text, ...turn.followups], budget);
      if (!first) {
        stopReason = "speech_limit";
        break;
      }
      say.text = first;
      turn.followups = rest;
    }
    followups = event.live ? turn.followups : [];
    if (!event.live && turn.followups.length) {
      const speech = turn.skills.find((s) => s.name === "speak");
      speech.text = [speech.text, ...turn.followups].join("\n");
    }
    if (fingerprint) event.seen?.add(fingerprint);
    const plan = schedule(turn, event);
    performed = plan.calls.map((s) => s.name);
    wait =
      plan.sleep ||
      turn.next === "wait" ||
      ["wait", "still", "sleep"].includes(call.name);
    stopReason = plan.sleep
      ? "sleep_requested"
      : wait
        ? "model_wait"
        : "model_continue";
    if (wait && services.world) {
      const explicit = turn.idle ?? call.idle;
      services.world.idle(
        profile.id,
        explicit && explicit !== "auto"
          ? explicit
          : call.name === "still"
            ? "still"
            : plan.sleep
              ? "auto"
              : preferredIdle(here.development, here),
      );
      ctx.worldChanged = true;
    }
    if (canUpdate) bond = evaluateBond(turn.bond, limit);
    if (bond) {
      const adjust = services.growth?.policy?.(profile.id, "bond", {
        score: state.score,
        delta: bond.delta,
        limit,
        tension: affect.tension,
      });
      if (adjust?.magnitude != null) {
        const amount = Math.min(limit, Math.round(adjust.magnitude));
        bond = amount
          ? { ...bond, delta: Math.sign(bond.delta) * amount }
          : undefined;
      }
    }
    changes = turn.affect;
    ctx.affect = appraise(ctx.affect, changes, world?.clock?.now);
    const execute = () =>
      executePlan(plan, ctx, signal, services.skillTimeout).then(finish);
    if (event.defer && plan.defer) {
      event.defer(execute());
      return null;
    }
    return execute();
  }
  return finish();
  function finish() {
    signal.throwIfAborted();
    return {
      issue: issue ?? ctx.issue,
      wait: ctx.unavailable || ctx.activityFinished ? false : wait,
      goal,
      followups: ctx.followupsInvalid ? [] : followups,
      stopReason: ctx.unavailable ? "unavailable" : stopReason,
      sleepFor: ctx.sleepFor,
      outfit: here.outfit,
      bond,
      bondSource: event.bondSource,
      worldChanged: ctx.worldChanged,
      notesChanged: ctx.notesChanged,
      clip: ctx.clip,
      studioChanged: ctx.changed || ctx.unavailable,
      performed,
      expected: ctx.expected,
      choice,
      belief,
      support,
      changes,
      speech: ctx.speech,
      affect: ctx.affect,
      speaker: ctx.speakerCommand,
      performance: ctx.performance,
      audio: ctx.audio,
      events: ctx.events,
      action: ctx.action,
    };
  }
}

async function liveLoop(id, store, services, agent, initial, profile, client) {
  const signal = AbortSignal.any([agent.controller.signal, initial.signal]);
  const tasks = taskInbox(signal);
  let recovery,
    retryBatch,
    speechBudget,
    attempt = 0;
  let waiting = false,
    failed = false;
  const mediaSet = {},
    observations = [];
  const inbox = [],
    done = [],
    blocked = new Set(),
    projects = new Set(),
    seen = new Set(),
    used = new Set();
  let pendingGoal,
    goalChecks = 0;
  let latest = initial,
    serial = 0,
    spoken = 0,
    processingReminder = false,
    steps = 0;
  const receive = (event) => {
    tasks.notify();
    if (event.wardrobe) {
      inbox.push({ wardrobe: event.wardrobe, ready: Promise.resolve() });
      return;
    }
    if (event.notes?.length) {
      for (const row of event.rows) initial.push({ type: "input", row });
      inbox.push({ notes: event.notes, ready: Promise.resolve() });
      return;
    }
    if (inbox.length >= 12) throw Error("queue full");
    signal.throwIfAborted();
    const row = store.append(id, "user", event.message, event.created);
    event.push({ type: "input", row });
    services.calendar?.record(id, event.message);
    const command =
      !event.media && services.notebook && directReminder(event.message);
    const entry = {
      row,
      media: event.media,
      invitedAddon: event.invitedAddon,
      approval: proposalGate(),
    };
    if (services.system) {
      const gate = AbortSignal.any([
        signal,
        AbortSignal.timeout(services.systemTimeout ?? 6500),
      ]);
      const managed = bounded(
        Promise.resolve().then(() =>
          services.system.dispatch(id, {
            type: "input",
            message: event.message,
            signal: gate,
            push: initial.push,
            timer: !!command,
            propose: entry.approval.propose,
          }),
        ),
        gate,
      )
        .then((result) => {
          if (result?.viewer) entry.movement = result;
          else entry.environment = result;
        })
        .catch(() => {
          if (!signal.aborted) initial.push({ type: "world" });
        });
      tasks.add(managed);
    }
    if (command) {
      const receipt = {
        owner: id,
        notebook: services.notebook,
        timeZone: services.world?.snapshot(id)?.clock?.zone ?? event.timeZone,
        events: [],
      };
      coreSkills.notebook.run(receipt, command);
      const { content } = receipt.events[0];
      const note = store.append(
        id,
        "tool",
        JSON.stringify({ content }),
        store.now(),
        "system",
      );
      event.push({ type: "input", row: { ...note, role: "system", content } });
      return;
    }
    services.world?.observe?.(id, event.position);
    latest = event;
    const seq = ++serial;
    inbox.push(entry);
    const runtime = services.growth?.workshop?.runtime;
    const current = services.world?.snapshot(id);
    runtime?.fire(id, "onMessage", "character", current);
    runtime?.fire(id, "beforeReflex", "character", current);
    const sensation = localImpression(
      store.context(id, 32),
      "user",
      event.message,
      store.now(),
      row.id,
      profile,
    );
    const quick = reactTo(
      store,
      services,
      profile,
      event.message,
      signal,
      sensation,
    )
      .then((value) => {
        runtime?.fire(id, "afterReflex", "character", current);
        if (signal.aborted || seq !== serial) return;
        const affect = perceive(
          store.affect(id),
          value,
          store.now(),
          sensation,
        );
        store.saveAffect(id, affect);
        if (!value) return;
        const { bubble, ...reaction } = value;
        entry.impulse = { ...reaction, id: row.id };
        if (bubble && !done.length && initial === event)
          initial.progress?.("thinking", undefined, bubble);
        initial.push({ type: "reflex", impulse: entry.impulse, affect });
      })
      .catch(() => {});
    entry.ready = quick;
  };
  async function waitForEnvironment() {
    let task;
    while ((task = services.world?.preparing?.(id))) {
      initial.push({ type: "world" });
      await bounded(
        Promise.resolve(task).catch(() => {}),
        signal,
      );
      initial.push({ type: "world" });
    }
  }
  agent.live = { session: initial.session, receive, signal };
  try {
    if (!initial.wake || initial.notes || initial.wardrobe) receive(initial);
    if (!initial.wake && !inbox.length) return { complete: true };
    for (;;) {
      signal.throwIfAborted();
      if (services.memory?.sleeping(id)) break;
      await waitForEnvironment();
      signal.throwIfAborted();
      if (services.memory?.sleeping(id)) break;
      if (
        initial.continuous &&
        !serial &&
        !inbox.length &&
        !tasks.pending &&
        (agent.queue.length || !services.continuous?.active(id))
      )
        break;
      if (waiting && !inbox.length && !tasks.ready.length) {
        if (!tasks.pending) break;
        await tasks.wait();
        continue;
      }
      waiting = false;
      initial.progress?.("thinking");
      const batch = retryBatch ?? [];
      retryBatch = undefined;
      const newArrival = inbox.length > 0;
      while (inbox.length) {
        const arrivals = inbox.splice(0);
        batch.push(...arrivals);
        await Promise.all(arrivals.map((r) => r.ready));
        signal.throwIfAborted();
      }
      if (newArrival) {
        attempt = 0;
        delete mediaSet.sight;
        delete mediaSet.hearing;
        delete mediaSet.video;
        steps = 0;
        spoken = 0;
        observations.length = 0;
        used.clear();
        seen.clear();
        projects.clear();
        if (batch.some((x) => x.row)) blocked.clear();
      }
      for (const item of batch)
        if (item.media) mediaSet[item.media.kind] = item.media;
      const impulses = batch.map((r) => r.impulse).filter(Boolean);
      const ceiling = services.settings?.().speechLimit ?? 10;
      if (batch.length || speechBudget === undefined) {
        const { energy, tension } = settle(store.affect(id), store.now());
        speechBudget = Math.round(
          services.growth?.policy?.(id, "dialogue", {
            limit: ceiling,
            messages: batch.filter((item) => item.row).length,
            energy,
            tension,
          })?.lines ?? ceiling,
        );
      }
      const maxSpeech = Math.min(ceiling, speechBudget);
      if (spoken >= maxSpeech && !tasks.ready.length) {
        waiting = true;
        continue;
      }
      const world = services.world?.snapshot(id);
      const due = batch.flatMap((r) => r.notes ?? []);
      const fresh = batch.filter((r) => r.row);
      const wardrobe = batch.map((r) => r.wardrobe).filter(Boolean);
      if (batch.length) processingReminder = !!due.length;
      if (pendingGoal && verifyGoal(pendingGoal, services, id) !== "open")
        pendingGoal = undefined;
      const scene = {
        pendingGoal,
        due,
        wardrobe,
        processingReminder,
        environment: batch.map((e) => e.environment).filter(Boolean),
        viewerMovement: batch.findLast((item) => item.movement)?.movement,
        reminderReceipts: store.recentReminders?.(id),
        notebook: services.notebook?.list(id).map(({ id, task, due }) => ({
          id,
          task,
          due: new Date(due).toISOString(),
          local: new Date(due).toLocaleString("zh-CN", {
            timeZone: world?.clock?.zone ?? "UTC",
            hour12: false,
          }),
        })),
        remaining: maxSpeech - spoken,
        world,
        autonomous:
          !!initial.wake &&
          !serial &&
          !processingReminder &&
          !initial.wardrobe &&
          !wardrobe.length,
        fresh: fresh.length,
        continuous: !!initial.continuous && !serial && !processingReminder,
        offline: !!initial.offline,
        spokenThisTurn: spoken,
        impulses,
        done: done.slice(-8),
        observations: observations.slice(-3),
      };
      const event = {
        ...latest,
        push: initial.push,
        invitedAddon: fresh.findLast((item) => item.invitedAddon)?.invitedAddon,
        message: fresh.length
          ? fresh.map((item) => item.row.content).join("\n")
          : latest.message,
        recovery,
        freshIds: fresh.map((item) => item.row.id),
        bondSource: fresh.at(-1)?.row.id,
        sense: initial.sense,
        defer: tasks.add,
        observations,
        thoughts: initial.thoughts,
        progress: initial.progress,
        live: true,
        scene,
        mediaSet: { ...mediaSet },
        videoInput: fresh.length
          ? fresh.map((r) => r.row.content).join(" ")
          : latest.message,
        used,
        projects,
        blocked,
        seen,
        affect: settle(store.affect(id), store.now()),
        recent: store.recentState(id),
        release: (target) => initial.push({ type: "release", target }),
      };
      const ids = new Set(fresh.map((item) => item.row.id));
      const history = services.memory?.context(id) ?? store.context(id);
      const context = (
        recovery && !recovery.skill
          ? history.slice(-Math.max(12, fresh.length))
          : history
      ).map((row) =>
        ids.has(row.id)
          ? { ...row, content: "【刚收到】" + row.content }
          : row.role === "user" && directReminder(row.content)
            ? {
                ...row,
                content: "【历史倒计时请求，勿重新执行】" + row.content,
              }
            : row,
      );
      const decision =
        !batch.length && tasks.ready.length
          ? tasks.ready.shift()
          : await stepAgent(client, profile, context, event, services, signal);
      signal.throwIfAborted();
      if (decision?.issue?.retry) {
        const fault = decision.issue;
        const persistent =
          ["length", "context"].includes(fault.reason) &&
          recovery?.reason === fault.reason;
        if (!persistent) {
          attempt++;
          recovery = {
            ...fault,
            previous: recovery?.skill ? recovery : recovery?.previous,
          };
          retryBatch = batch;
          const delayMs = retryDelay(fault, attempt);
          const delay = Math.max(
            delayMs,
            services.growth?.policy?.(id, "recovery", { attempt, delayMs })
              ?.delayMs ?? delayMs,
          );
          console.info("[agent-retry]", id, {
            attempt,
            reason: fault.reason,
            delay,
          });
          if (!inbox.length && !agent.queue.length) {
            initial.progress?.("thinking");
            await tasks.pause(services.retryDelayMs ?? delay);
          }
          if (agent.queue.length && !inbox.length) break;
          continue;
        }
      }
      if (decision) {
        attempt = 0;
        recovery = decision.issue?.skill ? decision.issue : undefined;
        if (recovery && recovery.reason !== "timeout") {
          projects.delete(recovery.skill);
          if (recovery.operation)
            projects.delete(recovery.skill + ":" + recovery.operation);
        }
      }
      if (decision && fresh.length && services.storeChoices)
        services.storeChoices.record(id, fresh.at(-1).row.id, decision);
      for (const input of fresh) {
        const applied = input.approval?.decide(
          input === fresh.at(-1) && !inbox.length ? decision : null,
        );
        if (applied)
          tasks.add(
            Promise.resolve(applied)
              .then(() => {
                initial.push({ type: "world" });
              })
              .catch(() => {}),
          );
      }
      if (!decision) {
        for (const item of wardrobe) services.studio?.store.ack(id, item.id);
        waiting = true;
        continue;
      }
      await Promise.resolve();
      await waitForEnvironment();
      signal.throwIfAborted();
      decision.affect = appraise(
        store.affect(id),
        decision.changes,
        store.now(),
      );
      const limit = ++steps >= Math.max(8, maxSpeech + 2);
      if (limit && !decision.wait)
        decision.events.push({
          type: "system",
          content: "这轮连续动作已暂停，等你继续。",
        });
      for (const item of wardrobe)
        decision.events.unshift({
          type: "system",
          content:
            item.status === "ready"
              ? "「" + item.name + "」已做好，收进衣橱了。"
              : "「" + item.name + "」暂时穿不了，仍穿着原来那身。",
        });
      const turn = store.recordTurn(id, event, decision);
      services.community?.gesture?.(id, turn.action);
      for (const item of wardrobe) services.studio?.store.ack(id, item.id);
      const result = await Promise.resolve()
        .then(() => initial.deliver(turn, signal))
        .catch(() => {
          signal.throwIfAborted();
          return { status: "unavailable" };
        });
      signal.throwIfAborted();
      if (result?.position) {
        latest.position = result.position;
        services.world?.observe?.(id, result.position);
      }
      if (result?.speaker) latest.speaker = result.speaker;
      if (typeof result?.voice === "boolean") latest.voice = result.voice;
      done.push({
        impulses,
        skills: decision.performed,
        choice: decision.choice,
        belief: decision.belief,
        action: turn.action,
        said: decision.speech?.slice(0, 180),
        result: result?.status,
        issue: decision.issue,
        notices: decision.events
          .filter((e) => e.type === "system")
          .map((e) =>
            backstage(e.content) ? "这件事暂时做不了。" : e.content,
          ),
      });
      let timedOut = result?.status === "timeout";
      let delivered =
        decision.performance === "sing" ? 1 : countSpeech(decision.speech);
      while (
        !timedOut &&
        decision.followups.length &&
        !services.memory?.cognition?.(id).required
      ) {
        const current = worn(
          wardrobeFor(services, id, services.world?.snapshot?.(id)),
        );
        if (
          JSON.stringify(current) !== JSON.stringify(decision.outfit) ||
          contradictsOutfit(decision.followups[0], current)
        )
          break;
        const text = decision.followups.shift();
        const extra = {
          events: [],
          signal,
          action: "idle",
          voice:
            latest.voice === false
              ? undefined
              : () => services.voice?.(profile),
        };
        initial.progress?.("speak");
        await executePlan(
          { calls: [{ name: "speak", text }] },
          extra,
          signal,
          services.skillTimeout,
        );
        if (!extra.speech) break;
        signal.throwIfAborted();
        extra.affect = settle(store.affect(id), store.now());
        const row = store.recordTurn(id, event, extra);
        const receipt = await Promise.resolve()
          .then(() => initial.deliver(row, signal))
          .catch(() => {
            signal.throwIfAborted();
            return { status: "unavailable" };
          });
        signal.throwIfAborted();
        timedOut = receipt?.status === "timeout";
        if (receipt?.position) latest.position = receipt.position;
        if (receipt?.speaker) latest.speaker = receipt.speaker;
        if (typeof receipt?.voice === "boolean") latest.voice = receipt.voice;
        done.push({
          skills: ["speak"],
          said: text.slice(0, 180),
          result: receipt?.status,
        });
        delivered += countSpeech(text);
      }
      if (decision.followups.length) done.at(-1).unsaid = decision.followups;
      spoken += delivered;
      if (spoken >= maxSpeech) decision.stopReason = "speech_limit";
      if (
        decision.stopReason?.endsWith("_error") ||
        decision.stopReason?.startsWith("invalid") ||
        (!decision.performed.length && decision.stopReason !== "stale_bedtime")
      )
        failed = true;
      const assessment = assessStep({
        id,
        decision,
        services,
        queued: inbox.length,
        otherQueued: agent.queue.length,
        receipt: timedOut ? "timeout" : result?.status,
        goal: pendingGoal,
        checks: goalChecks,
        limit,
        atSpeechLimit: spoken >= maxSpeech,
      });
      const { goal, status, failedAction } = assessment;
      if (goal) done.at(-1).goal = { ...goal, status };
      if (assessment.effect) done.at(-1).effect = assessment.effect;
      pendingGoal = assessment.pending;
      goalChecks = assessment.checks;
      console.info(
        "[agent-step]",
        id,
        JSON.stringify({
          step: steps,
          trigger: fresh.length
            ? "user"
            : wardrobe.length
              ? "wardrobe"
              : due.length
                ? "reminder"
                : scene.continuous
                  ? initial.offline
                    ? "server"
                    : "page"
                  : scene.autonomous
                    ? "idle"
                    : "continuation",
          skills: decision.performed,
          goal: goal?.kind,
          goalStatus: status,
          effect: assessment.effect,
          delivered,
          queued: inbox.length,
          decision: decision.stopReason,
          receipt: timedOut ? "timeout" : result?.status,
          limit,
        }),
      );
      if (assessment.asleep) {
        initial.push?.({ type: "world" });
        break;
      }
      if (failedAction)
        recovery = {
          skill: decision.performed[0] ?? "action",
          reason: "未确认播放，请先核对状态",
        };
      if (failedAction)
        for (const skill of decision.performed) blocked.add(skill + ":");
      waiting = assessment.waiting;
      if (waiting && !tasks.pending) break;
    }
    return failed ? { complete: true, failed: true } : { complete: true };
  } finally {
    agent.live = null;
  }
}

export function characterAgents(store, services) {
  services = { ...services, readBond: store.bond };
  const agents = new Map();
  async function drain(id, agent) {
    while (agent.queue.length) {
      const { event, resolve, reject } = agent.queue.shift();
      try {
        if (services.memory?.sleeping(id)) {
          resolve({ skipped: true, asleep: true });
          continue;
        }
        const profile = JSON.parse(store.read(id));
        const client = services.soul();
        if (!profile?.done) throw Error("unavailable");
        const cognition = services.memory?.cognition?.(id);
        if (!client && !cognition?.required) throw Error("unavailable");
        async function finish(result) {
          if (
            !agent.queue.length &&
            services.memory &&
            !services.memory.sleeping(id) &&
            !agent.controller.signal.aborted
          ) {
            const load = services.memory.cognition?.(id);
            if (load?.required) {
              const rest = await services.memory.decideRest(
                id,
                profile,
                client,
                agent.controller.signal,
                undefined,
                load,
              );
              if (
                commitSleep(id, rest, services, agent.queue.length) === "done"
              ) {
                if (result) result.worldChanged = true;
                event.push?.({ type: "world" });
              }
            }
          }
          resolve(result);
        }
        if (event.worldTurn) {
          const signal = AbortSignal.any([
            agent.controller.signal,
            event.signal,
          ]);
          signal.throwIfAborted();
          if (cognition?.required) {
            const rest = await services.memory.decideRest(
              id,
              profile,
              client,
              signal,
              event.heard,
              cognition,
            );
            if (rest.speech) event.onRest?.(rest.speech);
            if (
              commitSleep(id, rest, services, agent.queue.length) === "failed"
            )
              throw Error("未能进入睡眠");
            resolve({ asleep: true, pass: true });
            continue;
          }
          const result = await event.worldTurn({
            cognition,
            profile,
            client,
            signal,
            async react(heard, sensation) {
              const response = await reactTo(
                store,
                services,
                profile,
                heard.text,
                signal,
                sensation,
                heard.actor,
              );
              signal.throwIfAborted();
              const state = perceive(
                store.affect(id),
                response,
                store.now(),
                sensation,
              );
              store.saveAffect(id, state);
              return { state, response };
            },
            queued: () => agent.queue.length > 0,
            lastRest: services.memory?.lastRest?.(id),
            affect: settle(store.affect?.(id), store.now()),
            relationship: store.bond?.(
              id,
              services.settings?.().bondLimit ?? 3,
            ),
            history: (services.memory?.context(id) ?? store.context(id))
              .slice(-6)
              .map((r) => ({
                role: r.role,
                text: r.content.slice(0, 240),
                at: r.created_at,
              })),
            outlook: (peers) => services.memory?.outlook?.(id, peers),
            recall: (query) =>
              services.memory
                ?.recall(id, query, true)
                ?.map(({ text, kind, when }) => ({ text, kind, when })),
          });
          if (result?.affect && !signal.aborted)
            store.saveAffect?.(
              id,
              appraise(store.affect?.(id), result.affect, store.now()),
            );
          if (result?.sleepFor !== undefined && !signal.aborted) {
            const status = commitSleep(
              id,
              result,
              services,
              agent.queue.length,
            );
            if (status === "failed") throw Error("未能进入睡眠");
          }
          await finish(result);
          continue;
        }
        if (event.live) {
          await finish(
            await liveLoop(id, store, services, agent, event, profile, client),
          );
          continue;
        }
        if (cognition?.required) {
          const rest = await stepAgent(
            client,
            profile,
            [],
            event,
            services,
            agent.controller.signal,
          );
          const recorded = store.recordTurn(id, event, rest);
          recorded.worldChanged =
            commitSleep(id, rest, services, agent.queue.length) === "done";
          resolve(recorded);
          continue;
        }
        const approval = proposalGate();
        if (event.message) services.calendar?.record(id, event.message);
        if (event.message)
          await services.system?.dispatch(id, {
            type: "input",
            message: event.message,
            propose: approval.propose,
            signal: agent.controller.signal,
          });
        const sensation = localImpression(
          store.context(id, 32),
          "user",
          event.message,
          store.now(),
          undefined,
          profile,
        );
        const impulse = await reactTo(
          store,
          services,
          profile,
          event.message,
          agent.controller.signal,
          sensation,
        );
        const affect = perceive(
          store.affect?.(id),
          impulse,
          store.now(),
          sensation,
        );
        store.saveAffect?.(id, affect);
        const turn = await stepAgent(
          client,
          profile,
          services.memory?.context(id) ?? store.context(id),
          { ...event, affect, recent: store.recentState(id) },
          services,
          agent.controller.signal,
        );
        agent.controller.signal.throwIfAborted();
        await approval.decide(turn);
        const recorded = store.recordTurn(id, event, turn);
        services.community?.gesture?.(id, turn.action);
        if (commitSleep(id, turn, services, agent.queue.length) === "done")
          recorded.worldChanged = true;
        await finish(recorded);
      } catch (e) {
        reject(e);
      }
    }
    if (agents.get(id) === agent) {
      agents.delete(id);
      if (services.memory)
        try {
          services.memory.sync(id);
        } catch {
          console.warn("[memory] deferred indexing", id);
        }
    }
  }
  return {
    enqueue(id, event) {
      return new Promise((resolve, reject) => {
        if (services.memory?.sleeping(id))
          return resolve(
            event.wake ? { skipped: true } : { skipped: true, asleep: true },
          );
        let agent = agents.get(id);
        const wake = !agent;
        if (!agent) {
          agent = { queue: [], controller: new AbortController() };
          agents.set(id, agent);
        }
        if (
          event.live &&
          agent.live &&
          !agent.live.signal.aborted &&
          (event.wardrobe ||
            event.notes?.length ||
            agent.live.session === event.session)
        ) {
          agent.live.receive(event);
          resolve({ accepted: true });
          return;
        }
        if (agent.queue.length >= 8) return reject(Error("queue full"));
        agent.queue.push({ event, resolve, reject });
        if (wake) void drain(id, agent);
      });
    },
    stop(id) {
      const agent = agents.get(id);
      if (!agent) return;
      agent.controller.abort();
      agents.delete(id);
      for (const job of agent.queue.splice(0)) job.reject(Error("stopped"));
    },
    sleeping: (id) => !agents.has(id),
  };
}
