// Edit card (Home's Advanced): the progress card's own lines in status.yaml (span, Hung, its text and the last day it shows)
// and the newest record in gantry-cycles.yaml (its time stamp, step, completion and note), corrected together as one change
// (`card-edit` in lib/changes.js). The span is one field for both files. The time stamp is behind a checkbox; a post or
// addendum at it moves with it, and when that changes the post's address, the form says so before it's saved.
import { useMemo } from "react";
import { View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk, useDraft } from "../state/desk.js";
import { headerOf, parseStatus } from "../lib/statusFile.js";
import { cardFor } from "../lib/card.js";
import { slugsOf } from "../lib/titles.js";
import { STAGES } from "../lib/stages.js";
import { longDate, clock, shortDate, todayKey } from "../lib/time.js";
import { GantryControls } from "../components/GantryControls.js";
import { CardTextField } from "../components/CardTextField.js";
import { CardPreview } from "../components/CardPreview.js";
import { TimeStampField } from "../components/TimeStampField.js";
import { StagePicker, progressToPost, stageToPost } from "../components/StagePicker.js";
import { Body, Button, Checkbox, Label, Notice, Panel, Row } from "../components/ui.js";

const looks = (tw) => ({
  // the name of the file a part of the form writes, over it
  file: tw`text-xs font-bold uppercase tracking-wider text-mute`,
  stamp: tw`font-semibold`,
});

/** Whose time stamp the record shares: { kind: "update" | "blog post" | "addendum", key, title }, or null. */
function postAt(parsed, key) {
  const note = parsed.notes.find((n) => n.key === key);
  if (note) return { kind: note.fields.post ? "blog post" : "update", key, title: note.title };
  const parent = parsed.notes.find((n) => n.followUps.some((f) => f.key === key));
  return parent ? { kind: "addendum", key, parent } : null;
}

/**
 * @param {object} props
 * @param {(change: object, opts: object) => void} props.onReview
 * @param {string|null} [props.draftKey] null for a waiting change reopened, which starts from its seed.
 * @param {object} [props.seed]
 */
export function EditCardScreen({ onReview, draftKey = "editcard", seed }) {
  const { tw } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const desk = useDesk();
  const head = headerOf(desk.parsed);
  const today = todayKey();
  // the newest record in gantry-cycles.yaml: the one Edit card corrects
  const record = desk.deskEntries[0] ?? null;
  const [d, update, reset] = useDraft(draftKey, () => ({
    span: head.span,
    complete: head.complete,
    cardText: head.cardText,
    cardTextUntil: head.cardTextUntil ?? today,
    time: record?.key ?? null,
    moving: false,
    memo: record?.noteToSelf ?? "",
    stage: record?.stage ?? undefined,
    progress: record?.progress ?? null,
    ...seed,
  }));
  const key = record?.key ?? null;
  // unticked, the time stamp is the record's own
  const time = key && d.moving && d.time ? d.time : key;
  const span = d.span ?? head.span;
  const stage = key ? stageToPost(d.stage, STAGES[0], d.memo ?? "", record?.stage, span) : undefined;
  const progress = stage ? progressToPost(d.progress, desk.deskEntries, span, stage, time) : null;
  // it can't end before today: it wouldn't show at all
  const until = d.cardTextUntil > today ? d.cardTextUntil : today;
  const change = {
    kind: "card-edit",
    key,
    time,
    span,
    complete: !!d.complete,
    cardText: d.cardText ?? "",
    cardTextUntil: until,
    stage,
    progress,
    noteToSelf: d.memo ?? "",
  };
  const preview = desk.preview(change);
  const unchanged = !preview.error && !preview.hunks.length && !preview.deskHunks.length;

  // what moving the time stamp does to the post there
  const post = key ? postAt(desk.parsed, key) : null;
  const moved = key && time !== key;
  let warning = null;
  if (moved && post && !preview.error) {
    if (post.kind === "addendum") {
      warning = `The ${clock(key)} addendum is at this time stamp, and moves with it.`;
    } else {
      const before = slugsOf(desk.parsed.notes).get(key);
      const after = slugsOf(parseStatus(preview.text).notes).get(time);
      const name = `The ${shortDate(key)} ${post.kind}`;
      warning =
        before !== after
          ? `${name} is at this time stamp, and moves with it. Its address changes from ?post=${before} to ?post=${after}, so links to it break. The site also builds its comment thread from its time stamp.`
          : `${name} is at this time stamp, and moves with it. Its address stays ?post=${before}, but the site builds its comment thread from its time stamp.`;
    }
  }

  return (
    <View style={tw`gap-3`}>
      <Body small mute>
        Advanced: the card's own lines in status.yaml and the newest record in gantry-cycles.yaml, corrected together as
        one change.
      </Body>

      <Body style={s.file}>status.yaml · the card</Body>
      <GantryControls value={{ span, complete: !!d.complete }} current={head} onChange={(g) => update(g)} />
      {key && <Body small mute>{`The span goes to both files: it's the ${clock(key)} record's span too.`}</Body>}
      <CardTextField
        value={d.cardText ?? ""}
        until={until}
        floor={today}
        onChange={(cardText) => update({ cardText })}
        onUntil={(day) => update({ cardTextUntil: day })}
      />
      <Body small mute>
        {head.cardTextFrom
          ? `Its Comments button opens Trackside, with the comment count of ?post=${head.cardTextFrom}.`
          : "Its button stays the Trackside one."}
      </Body>

      {key ? (
        <>
          <Body style={s.file}>gantry-cycles.yaml · newest record</Body>
          {d.moving ? (
            <TimeStampField value={time} onChange={(t) => update({ time: t })} note="To the quarter hour." />
          ) : (
            <Panel>
              <Label>Time stamp</Label>
              <Row>
                <Body style={s.stamp}>{longDate(key)}</Body>
                <Body style={s.stamp}>{clock(key)}</Body>
              </Row>
            </Panel>
          )}
          <Checkbox
            label="Change the time stamp"
            value={!!d.moving}
            onChange={(on) => update({ moving: on, time: key })}
          />
          {warning && <Notice tone="problem">{warning}</Notice>}
          <StagePicker
            text={d.memo ?? ""}
            value={d.stage}
            onChange={(st) => update({ stage: st })}
            progress={progress}
            onProgress={(p) => update({ progress: p })}
            entries={desk.deskEntries}
            time={time}
            span={span}
            fallback={record.stage ?? undefined}
            notes={d.memo ?? ""}
            onNotes={(m) => update({ memo: m })}
          />
        </>
      ) : (
        <Body small mute>
          gantry-cycles.yaml has no records yet, so there's only the card to edit.
        </Body>
      )}

      {preview.error && <Notice tone="problem">{preview.error}</Notice>}
      <CardPreview card={cardFor(preview.text, preview.deskText)} />
      <Button
        kind="green"
        title={unchanged ? "No changes yet" : "Review the edit"}
        disabled={unchanged || !!preview.error}
        onPress={() => onReview(change, { after: reset, ...(warning && { warning }) })}
      />
    </View>
  );
}
