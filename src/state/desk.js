// The Leash Log's state. Its database is its own copy of status.yaml (published with the artifact as status.yaml) plus the list of
// waiting changes on top of it, kept on this device. What every screen shows is that copy with the changes applied.
// Pushing hands the list to a Claude Code session, which syncs with main first, then commits each change and refreshes the
// copy, listing what it committed in pushed.json; the Leash Log then drops those from its list. A request saved in the outbox and
// not yet handled is `pending`; the Leash Log starts the session for it once (`started`, services/outbox.js).
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { commitMessage, photosOf } from "../lib/changes.js";
import { applyAllBoth, applyBoth } from "../lib/deskChanges.js";
import { EMPTY_DESK, parseDesk } from "../lib/deskFile.js";
import { SCHEDULE_FILE } from "../lib/scheduleFile.js";
import { replaceChangeIn } from "../lib/entries.js";
import { pushedFromWidget, takeFromWidget, widgetPropsFor } from "../lib/checkInWidget.js";
import { withStats } from "../lib/postStats.js";
import { trackingOf } from "../lib/widgetTrack.js";
import { velocity } from "../lib/velocity.js";
import { parseStatus } from "../lib/statusFile.js";
import { tooNew } from "../lib/format.js";
import { ownFile } from "../platform/claude";
import { startSession } from "../services/outbox.js";
import { currentModel, DEFAULT_MODEL } from "../services/openrouter.js";
import { load, save } from "../platform/storage";
import { HAS_WIDGET, readTaps, showOnWidget } from "../platform/widget";

const DeskContext = createContext(null);
export const useDesk = () => useContext(DeskContext);

const newId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** State kept on this device under a key; with no key, only for as long as it's on screen. */
function usePersisted(key, initial) {
  const [value, setValue] = useState(() => (key ? load(key, initial) : initial));
  const [kept, setKept] = useState(true);
  useEffect(() => {
    if (key) setKept(save(key, value));
  }, [key, value]);
  return [value, setValue, kept];
}

/** Everything a screen reads from the files, for one state of them. */
function viewOf(files) {
  const parsed = parseStatus(files.status);
  const deskEntries = parseDesk(files.desk, files.schedule);
  return {
    text: files.status,
    deskText: files.desk,
    // shift-schedule.yaml, read only
    scheduleText: files.schedule,
    parsed,
    deskEntries,
    /** What a draft change would do to the files as they stand: { text, hunks, deskText, deskHunks, error }. */
    preview(change) {
      try {
        const r = applyBoth({ status: files.status, desk: files.desk, schedule: files.schedule }, change);
        return { text: r.status, hunks: r.hunks, deskText: r.desk, deskHunks: r.deskHunks, error: null };
      } catch (e) {
        return { text: files.status, hunks: [], deskText: files.desk, deskHunks: [], error: e.message };
      }
    },
    suggestMessage: (change) => commitMessage(change, files.status),
  };
}

export function DeskProvider({ children }) {
  // status.yaml's text, gantry-cycles.yaml's (the Leash Log's own records: notes to self and the gantry's steps),
  // shift-schedule.yaml's (the work schedule, read only), and where they came from
  const [copy, setCopy] = useState({ text: null, desk: null, schedule: null, error: null, meta: null });
  const [changes, setChanges, changesKept] = usePersisted("changes", []);
  const [photos, setPhotos, photosKept] = usePersisted("photos", {});
  // counts the saves: a form's draft from before the latest one is dropped, so saving anything clears every form
  const [draftsCleared, setDraftsCleared] = usePersisted("drafts-cleared", 0);
  const [push, setPush] = usePersisted("push", null); // { requestId, kind: "push"|"refresh", ids, requestedAt }; on the phone { via: "github", head, … }
  // on the phone, what the Leash Log shows about the GitHub token (the token itself is in the Keychain): { last4, expiresAt, checkedAt, rejected }
  const [tokenInfo, setTokenInfo] = usePersisted("token", null);
  // on the phone, what the Leash Log shows about the OpenRouter key (the key itself is in the Keychain):
  // { last4, limit, limitRemaining, checkedAt }; and the model chosen to write with
  const [aiKeyInfo, setAIKeyInfo] = usePersisted("ai-key", null);
  const [savedModel, setAIModel] = usePersisted("ai-model", DEFAULT_MODEL);
  const aiModel = currentModel(savedModel);
  // the request in the Leash Log's outbox that no session has answered yet, and the session started for it:
  // { id, state: "starting"|"started"|"failed"|"unsure", at?, error? }
  const [pending, setPending] = useState(null);
  const [started, setStarted] = usePersisted("started", null);

  // read the copy, and what the last push committed
  const reload = useCallback(async () => {
    try {
      const text = await ownFile("status.yaml");
      // a repo (or a desk published) before gantry-cycles.yaml existed has none yet
      const deskText = await ownFile("gantry-cycles.yaml").catch(() => EMPTY_DESK);
      // no schedule is no shutdowns and no nights off
      const scheduleText = await ownFile(SCHEDULE_FILE).catch(() => "");
      const meta = await ownFile("copy.json")
        .then(JSON.parse)
        .catch(() => null);
      const pushed = await ownFile("pushed.json")
        .then(JSON.parse)
        .catch(() => null);
      const outbox = await ownFile("outbox.json")
        .then(JSON.parse)
        .catch(() => null);
      setCopy({ text, desk: deskText, schedule: scheduleText, error: null, meta });
      setPending(outbox?.id && outbox.id !== meta?.handled ? outbox : null);
      if (pushed?.pushed?.length) {
        const done = new Set(pushed.pushed);
        setChanges((cs) => cs.filter((c) => !done.has(c.id)));
        setPush((p) => (p && p.kind === "push" && p.ids.every((id) => done.has(id)) ? null : p));
      }
      // the request the copy says it handled is done
      setPush((p) => (p && meta?.handled && meta.handled === p.requestId ? null : p));
    } catch (e) {
      setCopy((c) => ({ ...c, error: `The Leash Log's copy of status.yaml didn't load (${e.message}).` }));
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  // and every minute after, while the Leash Log is on screen, and as soon as it's back on screen (on the phone, a look at main
  // that finds it unchanged costs nothing against GitHub's limit: platform/claude.native.js)
  useEffect(() => {
    const timer = setInterval(() => AppState.currentState === "active" && reload(), 60 * 1000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && reload());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [reload]);

  // a start the page reloaded in the middle of may or may not have reached Claude Code
  useEffect(() => {
    setStarted((s) => (s?.state === "starting" ? { ...s, state: "unsure" } : s));
  }, []);

  const start = useCallback(async (req) => {
    setStarted({ id: req.id, state: "starting" });
    try {
      await startSession(req);
      setStarted({ id: req.id, state: "started", at: new Date().toISOString() });
    } catch (e) {
      setStarted({
        id: req.id,
        state: e.unsure ? "unsure" : "failed",
        error: { message: e.message, detail: e.detail ?? "", manual: e.manual ?? null },
      });
    }
  }, []);
  // each saved request starts its session once; starting it again is the person's choice
  useEffect(() => {
    if (pending && started?.id !== pending.id) start(pending);
  }, [pending, started?.id, start]);

  // photos nothing refers to any more are forgotten
  useEffect(() => {
    const used = new Set(changes.flatMap((c) => photosOf(c).map((b) => b.photoId)));
    const unused = Object.keys(photos).filter((id) => !used.has(id) && !photos[id].draft);
    if (unused.length) setPhotos((ps) => Object.fromEntries(Object.entries(ps).filter(([id]) => !unused.includes(id))));
  }, [changes]);

  const working = useMemo(
    () =>
      copy.text == null
        ? null
        : applyAllBoth({ status: copy.text, desk: copy.desk ?? EMPTY_DESK, schedule: copy.schedule ?? "" }, changes),
    [copy.text, copy.desk, copy.schedule, changes],
  );
  const view = useMemo(() => (working ? viewOf(working) : null), [working]);
  const deskEntries = view?.deskEntries ?? [];

  // The check-in widget (widget/CheckIn.js). As soon as the app is on screen, and whenever the copy is read or the waiting
  // changes change, what was done on it is done to them: a new check-in joins them, and one that was swapped or undone there
  // goes. Then it's shown where things stand. `tapped` is the last tap taken, kept with the changes, so a tap is never taken
  // twice. Drafts are left as they are. What the widget pushed itself (lib/widgetPush.js) is followed like a push from here;
  // `widget-pushed` is the last one taken.
  const [tapped, setTapped] = usePersisted("widget-tapped", 0);
  const [widgetPushed, setWidgetPushed] = usePersisted("widget-pushed", 0);
  const [woken, setWoken] = useState(0);
  const shown = useRef(null);
  useEffect(() => {
    if (!HAS_WIDGET) return;
    const sub = AppState.addEventListener("change", (s) => s === "active" && setWoken((n) => n + 1));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!HAS_WIDGET || copy.text == null || !changesKept) return;
    let over = false;
    readTaps().then((kept) => {
      if (over) return;
      const files = { status: copy.text, desk: copy.desk ?? EMPTY_DESK, schedule: copy.schedule ?? "" };
      const sent = push && !push.landed && !push.failed ? (push.ids ?? []) : [];
      const went = pushedFromWidget(files, changes, kept.pushed, widgetPushed);
      if (went) {
        const savedAt = new Date().toISOString();
        const added = went.add.map((c) => ({ ...c.change, id: newId(), message: c.message, savedAt }));
        setWidgetPushed(went.at);
        setTapped((t) => Math.max(t, ...went.add.map((c) => c.change.widget)));
        setChanges((cs) => [...cs.filter((c) => !went.drop.includes(c.id)), ...added]);
        // it went on top of a push from here that was still landing, so its landing lands both
        const ids = [...sent.filter((id) => !went.drop.includes(id)), ...added.map((c) => c.id)];
        if (ids.length)
          setPush({
            kind: "push",
            via: "github",
            head: went.head,
            ids,
            skipped: [],
            requestedAt: new Date(went.at).toISOString(),
          });
        return;
      }
      // its push is under way: what comes of it shows the next time the app looks
      if (Date.now() - kept.pushing < 60 * 1000) return;
      const taken = takeFromWidget(files, changes, sent, kept, tapped);
      if (taken) {
        const savedAt = new Date().toISOString();
        const added = taken.add.map((c) => ({ ...c.change, id: newId(), message: c.message, savedAt }));
        setTapped(taken.tapped);
        setChanges((cs) => [...cs.filter((c) => c.id !== taken.drop), ...added]);
        return;
      }
      const props = { ...widgetPropsFor(files, changes, sent, !!tokenInfo?.widget), ...trackingOf(push) };
      const now = JSON.stringify(props);
      // showing it again also puts it back on its first page
      const same = !kept.paged && kept.held === props.held && kept.taps.length === props.taps.length;
      if (same && shown.current === now) return;
      shown.current = now;
      showOnWidget({ ...props, glance: withStats(props.glance, kept.stats) });
    });
    return () => {
      over = true;
    };
  }, [copy, changes, changesKept, tapped, widgetPushed, push, woken, tokenInfo?.widget]);

  // its photos belong to the change now, not a draft
  const keepPhotos = (change) => {
    const ids = photosOf(change)
      .map((b) => b.photoId)
      .filter(Boolean);
    if (ids.length)
      setPhotos((ps) => {
        const out = { ...ps };
        for (const pid of ids) if (out[pid]) out[pid] = { ...out[pid], draft: false };
        return out;
      });
  };

  // saving anything clears every form: their drafts, and the photos only those drafts had
  const clearDrafts = () => {
    setDraftsCleared((n) => n + 1);
    setPhotos((ps) => Object.fromEntries(Object.entries(ps).filter(([, p]) => !p.draft)));
  };

  const value = useMemo(
    () => ({
      ready: copy.text != null,
      error: copy.error,
      meta: copy.meta,
      base: copy.text,
      text: null,
      deskText: null,
      scheduleText: null,
      parsed: null,
      deskEntries,
      preview: () => ({ text: null, hunks: [], deskText: null, deskHunks: [], error: null }),
      suggestMessage: () => "",
      ...view,
      /** The gantry's velocity from gantry-cycles.yaml (lib/velocity.js), with the waiting changes in it. */
      velocity: velocity(deskEntries),
      results: working?.results ?? new Map(),
      changes,
      photos,
      push,
      pending,
      /** The session started for the pending request, if any. */
      started: pending && started?.id === pending.id ? started : null,
      /** Starts the session for the pending request again. */
      startAgain: () => pending && start(pending),
      kept: changesKept && photosKept,
      /** The copy's files a newer build has written, in a format this one doesn't write: no push then (lib/format.js). */
      tooNew: tooNew({ status: copy.text, desk: copy.desk }),
      draftsCleared,
      reload,
      /** The files as they were just before a waiting change, for changing that change. */
      before(id) {
        const i = changes.findIndex((c) => c.id === id);
        return viewOf(
          applyAllBoth(
            { status: copy.text, desk: copy.desk ?? EMPTY_DESK, schedule: copy.schedule ?? "" },
            i < 0 ? changes : changes.slice(0, i),
          ),
        );
      },
      addChange(change, message) {
        const id = newId();
        setChanges((cs) => [...cs, { ...change, id, message, savedAt: new Date().toISOString() }]);
        keepPhotos(change);
        clearDrafts();
        return id;
      },
      /** A waiting change, changed: it keeps its place in the list, so its commit keeps its place too. */
      replaceChange(id, change, message) {
        setChanges((cs) => replaceChangeIn(cs, id, change, message, new Date().toISOString()));
        keepPhotos(change);
        clearDrafts();
      },
      removeChange: (id) => setChanges((cs) => cs.filter((c) => c.id !== id)),
      addPhoto(info) {
        const id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        setPhotos((ps) => ({ ...ps, [id]: { ...info, draft: true } }));
        return id;
      },
      dropPhotos: (ids) =>
        setPhotos((ps) => Object.fromEntries(Object.entries(ps).filter(([id]) => !ids.includes(id) || !ps[id].draft))),
      notePhoto: (id, patch) => setPhotos((ps) => (ps[id] ? { ...ps, [id]: { ...ps[id], ...patch } } : ps)),
      setPush,
      tokenInfo,
      setTokenInfo,
      aiKeyInfo,
      setAIKeyInfo,
      aiModel,
      setAIModel,
      /** Drops changes that are on main now (pushed from the phone). */
      dropChanges: (ids) => setChanges((cs) => cs.filter((c) => !ids.includes(c.id))),
    }),
    [
      copy,
      working,
      view,
      changes,
      photos,
      push,
      pending,
      started,
      tokenInfo,
      aiKeyInfo,
      aiModel,
      changesKept,
      photosKept,
      draftsCleared,
      reload,
      start,
    ],
  );
  return createElement(DeskContext.Provider, { value }, children);
}

/** Its screens see the files as they were before a waiting change, so that changing it doesn't clash with itself. */
export function BeforeChange({ id, children }) {
  const desk = useDesk();
  const value = useMemo(() => ({ ...desk, ...desk.before(id) }), [desk, id]);
  return createElement(DeskContext.Provider, { value }, children);
}

/** A form's draft, read or written from outside it: one form turning into another carries its values over (Position and Update). */
export const readDraft = (key, cleared) => {
  const kept = load(`draft.${key}`, null);
  return kept && kept.cleared === cleared ? kept.draft : null;
};
export const writeDraft = (key, cleared, draft) => save(`draft.${key}`, { cleared, draft });
/** A form's draft thrown away from outside it. A form's own reset isn't kept when the form leaves the screen in the same breath. */
export const dropDraft = (key) => save(`draft.${key}`, null);

/**
 * A screen's draft, kept on this device until anything is saved as a change: every save clears every form. With a null key,
 * only while it's on screen.
 */
export function useDraft(key, initial) {
  const { draftsCleared } = useDesk();
  const [kept, setKept] = usePersisted(key ? `draft.${key}` : null, null);
  const current = (k) => (k && k.cleared === draftsCleared ? k.draft : null);
  const draft = current(kept);
  const value = draft ?? (typeof initial === "function" ? initial() : initial);
  const update = useCallback(
    (patch) => setKept((k) => ({ cleared: draftsCleared, draft: { ...(current(k) ?? value), ...patch } })),
    [value, draftsCleared],
  );
  const reset = useCallback(() => setKept(null), []);
  return [value, update, reset, draft != null];
}
