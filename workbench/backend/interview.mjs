import {
  validCharacter,
  validExtras,
  validProfile,
  characterDetails,
} from "../../src/core/character/profile.mjs";
import {
  interviewPrompt,
  validateQuestions,
} from "../../src/modules/behavior/interview.mjs";
export function interviewApi(getClient, initialize) {
  return async (req, res, next) => {
    const flow = req.url === "/api/interview/flow";
    if (!flow && req.url !== "/api/interview") return next();
    const client = getClient();
    const enabled = !!client;
    function send(status, body) {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(body));
    }
    if (!flow && req.method === "GET")
      return send(200, { enabled, plan: initialize?.() });
    if (
      req.method !== "POST" ||
      req.headers["content-type"] !== "application/json" ||
      req.headers.origin !== "http://" + req.headers.host
    )
      return send(403, {});

    let profile;
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 65536) return send(413, {});
      }
      const values = JSON.parse(body);
      if (flow) {
        if (typeof values.id !== "string" || !validProfile(values, values.id))
          return send(400, {});
        return send(200, initialize("interview", values));
      }
      if (
        !validCharacter(values, !initialize) ||
        !validExtras(values.extraAnswers)
      )
        return send(400, {});
      profile = characterDetails(values);
    } catch {
      return send(400, {});
    }
    if (!enabled) return send(503, {});
    try {
      const plan = initialize?.("followups", profile);
      if (plan?.followups === 0) return send(200, []);
      const prompt = interviewPrompt(profile);
      if (plan)
        prompt[0].content +=
          "本次最多追问" + plan.followups + "题，侧重" + plan.topic + "。";
      send(
        200,
        validateQuestions(await client.submit("ask_questions", prompt)).slice(
          0,
          plan?.followups ?? 7,
        ),
      );
    } catch {
      send(502, {});
    }
  };
}
