import { completeSetup } from "../../src/modules/initialization/plan.mjs";
import { continuousRunner } from "../../src/application/conversation/continuous.mjs";
import { mediaInput } from "./studio.mjs";
import { presentations } from "./presentation.mjs";
import { serveAudio } from "./audio.mjs";
import { settle } from "../../src/modules/behavior/affect.mjs";
import { validProfile } from "../../src/core/character/profile.mjs";
import { characterAgents } from "../../src/application/conversation/agent.mjs";

export function profileApi(store, getClient, services = {}) {
  const playback = presentations();
  const agents = characterAgents(store, { soul: getClient, ...services });
  services.community?.connectAgents?.(agents);
  if (services.continuous) continuousRunner(store, agents, services).start();
  const dueRows = (id, notes) =>
    notes.map((note) => {
      const content = "记事本到点 · " + note.task;
      const row = store.append(
        id,
        "tool",
        JSON.stringify({ content }),
        store.now(),
        "system",
      );
      return { ...row, role: "system", content };
    });
  services.notebook?.start(async (id, notes) => {
    if (!store.confirmed(id)) return;
    const rows = dueRows(id, notes);
    services.world?.touch(id);
    await agents.enqueue(id, {
      live: true,
      wake: true,
      notes,
      rows,
      session: crypto.randomUUID(),
      signal: new AbortController().signal,
      message: "",
      created: store.now(),
      timeZone: notes[0].zone,
      voice: false,
      thoughts: false,
      push() {},
      deliver: async () => ({ status: "offline" }),
    });
  });
  return async (req, res, next) => {
    function send(code, body = {}) {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(body));
    }
    try {
      if (req.url === "/api/health") {
        store.check();
        return send(200, { ok: true });
      }
      const url = new URL(req.url, "http://localhost");
      const activity = url.pathname.match(
        /^\/api\/profiles\/([a-f0-9-]{36})\/activity$/,
      );
      if (activity && req.method === "GET") {
        const sessions = services.growth.workshop.sessions;
        if (!store.confirmed(activity[1])) return send(404);
        const state = sessions.snapshot(activity[1]);
        if (state) delete state.candidates;
        return send(200, {
          state,
          list: sessions.list(activity[1]),
          buttons: services.growth.workshop.menu.buttons(activity[1]),
        });
      }
      const ticket = url.pathname.match(
        /^\/api\/profiles\/([a-f0-9-]{36})\/chat\/presented$/,
      );
      if (ticket) {
        if (
          req.method !== "POST" ||
          req.headers.origin !== "http://" + req.headers.host ||
          req.headers["content-type"] !== "application/json"
        )
          return send(403);
        let body = "";
        req.setEncoding("utf8");
        for await (const data of req) {
          body += data;
          if (body.length > 1600000) return send(413);
        }
        const receipt = JSON.parse(body);
        if (receipt.sample != null) {
          try {
            receipt.sample = mediaInput(receipt.sample);
          } catch {
            return send(400);
          }
        }
        const ok = playback.accept(ticket[1], receipt);
        return send(ok ? 200 : 409, { ok });
      }
      const audio = url.pathname.match(
        /^\/api\/profiles\/([a-f0-9-]{36})\/chat\/audio\/(\d+)$/,
      );
      if (audio && ["GET", "HEAD"].includes(req.method)) {
        const clip = store.audio(audio[1], Number(audio[2]));
        if (!clip) return send(404);
        return serveAudio(req, res, clip.audio, clip.mime);
      }
      const receipt = url.pathname.match(
        /^\/api\/profiles\/([a-f0-9-]{36})\/chat\/playback$/,
      );
      if (receipt && req.method === "POST") {
        if (
          req.headers.origin !== "http://" + req.headers.host ||
          !store.read(receipt[1])
        )
          return send(403);
        const status = url.searchParams.get("status");
        if (
          ![
            "playing",
            "paused",
            "stopped",
            "blocked",
            "missing",
            "error",
          ].includes(status)
        )
          return send(400);
        console.info("[speaker]", receipt[1], status);
        return send(200, { ok: true });
      }
      const chat = url.pathname.match(
        /^\/api\/profiles\/([a-f0-9-]{36})\/chat$/,
      );
      if (chat) {
        const id = chat[1],
          doc = store.read(id);
        if (!doc) return send(404);
        const p = JSON.parse(doc);
        if (!p.done || (services.requireConfirmation && !store.confirmed(id)))
          return send(409);
        if (req.method === "GET" && url.searchParams.get("room") === "1")
          return send(200, {
            messages: store.history(
              id,
              400,
              url.searchParams.get("thoughts") === "1",
            ),
            affect: settle(store.affect(id)),
          });
        if (req.method === "GET")
          return send(
            200,
            store.history(id, 400, url.searchParams.get("thoughts") === "1"),
          );
        if (
          req.method !== "POST" ||
          req.headers.origin !== "http://" + req.headers.host ||
          req.headers["content-type"] !== "application/json"
        )
          return send(403);
        let body = "";
        req.setEncoding("utf8");
        for await (const part of req) {
          body += part;
          if (body.length > 44750000) return send(413);
        }
        const {
          message: inputText,
          activity: command,
          addonButton,
          night,
          thoughts,
          timeZone,
          room,
          voice,
          speaker,
          session,
          attachment,
          attachmentName,
          position,
          wake,
          reminder,
          wardrobeEvent,
          continuous,
        } = JSON.parse(body);
        let message = inputText;
        if (
          continuous === true &&
          (wake !== true || reminder || wardrobeEvent !== undefined)
        )
          return send(400);
        if (
          wake !== true &&
          (typeof message !== "string" ||
            !message.trim() ||
            message.length > 1200)
        )
          return send(400);
        if (wake !== true)
          await services.community?.checkIn?.((m) => m.id === id);
        else await services.community?.settling?.();
        if (services.memory?.sleeping(id))
          return wake === true
            ? send(200, { skipped: true })
            : send(409, {
                error: "asleep",
                asleep: true,
                message: "睡着了，请先唤醒。",
              });
        if (services.world?.preparing?.(id))
          return wake === true
            ? send(200, { skipped: true })
            : send(409, { error: "preparing" });
        let media;
        if (attachment != null) {
          try {
            media = mediaInput(attachment);
            if (media.kind === "video" && typeof attachmentName === "string")
              media.filename = attachmentName
                .split(/[\\/]/)
                .at(-1)
                .slice(0, 120);
          } catch {
            return send(400, { error: "invalid media" });
          }
        }
        if (!getClient()) return send(503, { error: "model_not_configured" });
        const stream =
          room === true && req.headers.accept === "application/x-ndjson";
        const live =
          stream &&
          typeof session === "string" &&
          /^[0-9a-f-]{36}$/.test(session);
        let invitation;
        if (addonButton) {
          if (
            !live ||
            wake ||
            command ||
            media ||
            wardrobeEvent ||
            reminder ||
            continuous
          )
            return send(400);
          const shop = services.growth.workshop;
          try {
            const state = shop.sessions.snapshot(id);
            invitation = shop.menu.resolve(
              addonButton.key,
              addonButton.value,
              state && !state.winner,
              id,
            );
            message = invitation.message;
          } catch (error) {
            return send(409, { error: "addon", message: error.message });
          }
        }
        if (command) {
          if (!live || wake || media || wardrobeEvent || reminder || continuous)
            return send(400);
          try {
            message = services.growth.workshop.sessions.user(id, command);
          } catch (e) {
            return send(409, { error: "activity", message: e.message });
          }
        }
        if (timeZone && services.world?.syncClock)
          services.world.syncClock(id, timeZone);
        let notes, rows, wardrobe;
        if (wardrobeEvent !== undefined) {
          if (
            !live ||
            !wake ||
            media ||
            reminder ||
            typeof wardrobeEvent !== "string" ||
            !services.studio
          )
            return send(400);
          if (services.memory?.sleeping(id))
            return send(200, { skipped: true });
          wardrobe = services.studio.store.claim(id, wardrobeEvent);
          if (!wardrobe) return send(200, { skipped: true });
        } else if (reminder === true) {
          if (!live || wake !== true || media || !services.notebook)
            return send(400);
          notes = services.notebook.take(id);
          if (!notes.length) return send(200, { skipped: true });
          rows = dueRows(id, notes);
          services.world?.touch(id);
        } else if (wake === true) {
          if (!live || media || !services.world) return send(400);
          if (
            services.memory?.sleeping(id) ||
            services.community?.active?.(id) ||
            !agents.sleeping(id) ||
            (continuous === true
              ? !services.continuous?.claim(id)
              : services.continuous?.active(id) || !services.world.claim(id))
          )
            return send(200, { skipped: true });
        } else services.world?.touch(id);
        const controller = new AbortController();
        const push = (data) => {
          if (!res.destroyed && !res.writableEnded)
            res.write(JSON.stringify(data) + "\n");
        };
        if (live)
          res.once("close", () => {
            if (!res.writableEnded) controller.abort();
          });
        const progress = stream
          ? (phase, mood, bubble) => {
              if (res.destroyed || res.writableEnded) return;
              res.write(
                JSON.stringify({
                  type: "progress",
                  phase,
                  bubble,
                  ...(thoughts === true && mood ? { mood } : {}),
                }) + "\n",
              );
            }
          : undefined;
        if (stream) {
          res.writeHead(200, {
            "Content-Type": "application/x-ndjson; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Accel-Buffering": "no",
          });
          if (!live) progress("thinking");
        }
        const turn = await agents.enqueue(id, {
          invitedAddon: invitation?.id,
          media,
          position,
          sense: live
            ? (kind, signal, location) =>
                playback.sense(id, session, push, kind, signal, location)
            : undefined,
          notes,
          wardrobe,
          rows,
          progress,
          live,
          session,
          push,
          signal: controller.signal,
          deliver: (turn, signal) =>
            playback.deliver(id, session, push, turn, signal),
          message: wake === true ? "" : message.trim(),
          wake: wake === true,
          continuous: continuous === true,
          speaker,
          voice: voice !== false,
          night: night === true,
          thoughts: thoughts === true,
          timeZone: typeof timeZone === "string" ? timeZone : "UTC",
          created: store.now(),
        });
        if (continuous === true) {
          services.continuous.finish(id, turn.failed);
          services.continuous.checkIn(id);
          services.world.touch(id);
        }
        if (stream)
          return res.end(JSON.stringify({ type: "result", turn }) + "\n");
        return send(200, room === true ? turn : turn.messages);
      }
      const match = req.url.match(/^\/api\/profiles(?:\/([a-f0-9-]{36}))?$/);
      if (!match) return next();
      const id = match[1];
      if (req.method === "GET") {
        if (!id) return send(200, store.list());
        const doc = store.read(id);
        return doc ? send(200, JSON.parse(doc)) : send(404);
      }
      if (!id || req.headers.origin !== "http://" + req.headers.host)
        return send(403);
      if (req.method === "DELETE") {
        const save = services.community?.residentSave(id);
        if (save)
          return send(409, {
            error: "请先在「" + save.name + "」存档中将角色移出世界",
          });
        agents.stop(id);
        services.memory?.close(id);
        store.remove(id);
        return send(200);
      }
      if (
        req.method !== "PUT" ||
        req.headers["content-type"] !== "application/json"
      )
        return send(400);
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 65536) return send(413);
      }
      const profile = JSON.parse(raw);
      if (!validProfile(profile, id)) return send(400);
      if (store.confirmed(id))
        return send(409, { error: "角色已确认，不能修改创建设定。" });
      if (
        profile.done &&
        services.initialize &&
        !completeSetup(profile, services.initialize("interview", profile))
      )
        return send(400, { error: "初始化步骤有更新，请检查尚未回答的问题。" });
      if (store.read(id) !== JSON.stringify(profile)) store.clearPreview(id);
      store.save(profile);
      return send(200);
    } catch (err) {
      if (res.headersSent) return res.end('{"type":"error"}\n');
      return send(err instanceof SyntaxError ? 400 : 500);
    }
  };
}
