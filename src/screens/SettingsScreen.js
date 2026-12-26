// Settings: the GitHub token the phone pushes with and the OpenRouter key and model it will write with (both kept in the
// Keychain; see platform/secrets), the kept AI prompts (lib/promptLog.js), shared as a zip, and where commits go. The
// Claude app version has neither: it pushes through Claude Code and asks Claude itself.
import { useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { useTw } from "../theme/tw.js";
import { useDesk } from "../state/desk.js";
import {
  canKeepToken,
  readToken,
  removeAIKey,
  removeToken,
  removeWidgetToken,
  saveAIKey,
  saveToken,
  saveWidgetToken,
} from "../platform/secrets";
import { BRANCH, checkToken, NEW_TOKEN_URL, REPO_NAME, AUTHOR } from "../services/github.js";
import { checkKey, MODELS, NEW_KEY_URL, priceText } from "../services/openrouter.js";
import { cachedPrices, refreshPrices } from "../services/modelPrices.js";
import { zipSync, strToU8 } from "fflate";
import { dateOf, todayKey } from "../lib/time.js";
import { clearPromptLog, promptFiles, promptLog } from "../lib/promptLog.js";
import { PROMPT_VERSION } from "../platform/promptVersion";
import { WRITES } from "../lib/format.js";
import { shareFile } from "../platform/shareFile";
import { Body, Button, Confirm, Field, Label, Link, Notice, Panel, Row } from "../components/ui.js";
import { Icon } from "../components/Icon";

const looks = (tw) => ({
  modelList: tw`rounded-md border border-line`,
  modelRow: tw`border-t border-line px-2.5 py-2`,
  modelRowFirst: tw`px-2.5 py-2`,
  modelChosen: tw`font-semibold`,
});

function TokenForm({ onSaved, onCancel }) {
  const { tw } = useTw();
  const desk = useDesk();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const info = await checkToken(value);
      await saveToken(value.trim());
      // the check-in widget goes on pushing, with the new one
      const widget = !!desk.tokenInfo?.widget;
      if (widget) await saveWidgetToken(value.trim());
      desk.setTokenInfo({ ...info, rejected: false, widget });
      setValue("");
      onSaved?.();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Body small mute>
        {`Push needs a fine-grained token: repository ${REPO_NAME} only, Contents: read and write, and Actions: read-only (so the Leash Log can follow a push more closely), nothing else, with an expiry date. Paste it once; it's kept in this iPhone's Keychain and never shown again.`}
      </Body>
      <Field
        value={value}
        onChangeText={setValue}
        placeholder="github_pat_…"
        label="GitHub token"
        mono
        secure
        noPrompt
      />
      {error && <Notice tone="problem">{error.message}</Notice>}
      <Row style={tw`justify-start`}>
        <Button
          kind="green"
          title={busy ? "Checking…" : "Check and save"}
          disabled={busy || !value.trim()}
          onPress={save}
        />
        {onCancel && <Button title="Cancel" onPress={onCancel} />}
        <Link href={NEW_TOKEN_URL} title="Make a token on GitHub" />
      </Row>
    </>
  );
}

/** Whether the check-in widget may push by itself, with its own copy of the token. */
function WidgetPush({ info }) {
  const { tw } = useTw();
  const desk = useDesk();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function change() {
    setBusy(true);
    setError(null);
    try {
      if (info.widget) await removeWidgetToken();
      else {
        const token = await readToken("Let the check-in widget push without Face ID");
        if (!token) throw new Error("The token isn't in the Keychain any more. Replace it first.");
        await saveWidgetToken(token);
      }
      desk.setTokenInfo((t) => t && { ...t, widget: !info.widget });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Body small mute>
        {info.widget
          ? "The check-in widget pushes its check-in without Face ID, even with the phone locked. It has its own copy of the token."
          : "The check-in widget can push its check-in without Face ID, even with the phone locked, as in the car."}
      </Body>
      {error && <Notice tone="problem">{error.message}</Notice>}
      <Row style={tw`justify-start`}>
        <Button
          small
          title={info.widget ? "Stop the widget pushing" : "Let the widget push"}
          disabled={busy}
          onPress={change}
        />
      </Row>
    </>
  );
}

function SavedToken({ info }) {
  const { tw, colors } = useTw();
  const desk = useDesk();
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const expired = info.expiresAt && new Date(info.expiresAt) < Date.now();
  const ok = !info.rejected && !expired;

  if (replacing) return <TokenForm onSaved={() => setReplacing(false)} onCancel={() => setReplacing(false)} />;
  return (
    <>
      <Row>
        <Body style={tw`font-mono`}>{`github_pat_••••••••${info.last4}`}</Body>
        <View style={tw`flex-row items-center gap-1`}>
          {ok && <Icon name="check" color={colors.green} />}
          <Body small mute>
            {ok ? "Works" : expired ? "Expired" : "Rejected by GitHub"}
          </Body>
        </View>
      </Row>
      <Body small mute>
        {`${REPO_NAME} · ${info.expiresAt ? `${expired ? "expired" : "expires"} ${dateOf(info.expiresAt)}` : "never expires"}`}
      </Body>
      {!info.expiresAt && <Notice>This token never expires. A token with an expiry date is safer.</Notice>}
      <Body small mute>
        Kept in this iPhone's Keychain, on this device only. Push here asks for Face ID each time.
      </Body>
      {removing ? (
        <View style={tw`gap-2 rounded-md bg-bg p-2.5`}>
          <Body small>Remove the token from this iPhone? Push won't work until you paste one again.</Body>
          <Row style={tw`justify-end`}>
            <Button small title="Cancel" onPress={() => setRemoving(false)} />
            <Button
              small
              kind="danger"
              title="Remove"
              onPress={async () => {
                await removeToken().catch(() => {});
                await removeWidgetToken().catch(() => {});
                desk.setTokenInfo(null);
                setRemoving(false);
              }}
            />
          </Row>
        </View>
      ) : (
        <Row style={tw`justify-start`}>
          <Button small title="Replace" onPress={() => setReplacing(true)} />
          <Button small kind="danger" title="Remove" onPress={() => setRemoving(true)} />
        </Row>
      )}
      <WidgetPush info={info} />
    </>
  );
}

function AIKeyForm({ onSaved, onCancel }) {
  const { tw } = useTw();
  const desk = useDesk();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const info = await checkKey(value);
      await saveAIKey(value.trim());
      desk.setAIKeyInfo(info);
      setValue("");
      onSaved?.();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Body small mute>
        Writing with a model needs an OpenRouter key. Give it a credit limit on OpenRouter, so it can never spend more
        than that. Paste it once; it's kept in this iPhone's Keychain and never shown again.
      </Body>
      <Field
        value={value}
        onChangeText={setValue}
        placeholder="sk-or-v1-…"
        label="OpenRouter key"
        mono
        secure
        noPrompt
      />
      {error && <Notice tone="problem">{error.message}</Notice>}
      <Row style={tw`justify-start`}>
        <Button
          kind="green"
          title={busy ? "Checking…" : "Check and save"}
          disabled={busy || !value.trim()}
          onPress={save}
        />
        {onCancel && <Button title="Cancel" onPress={onCancel} />}
        <Link href={NEW_KEY_URL} title="Make a key on OpenRouter" />
      </Row>
    </>
  );
}

const dollars = (n) => `$${n.toFixed(2)}`;

function SavedAIKey({ info }) {
  const { tw, colors } = useTw();
  const desk = useDesk();
  const [replacing, setReplacing] = useState(false);
  const [removing, setRemoving] = useState(false);

  if (replacing) return <AIKeyForm onSaved={() => setReplacing(false)} onCancel={() => setReplacing(false)} />;
  return (
    <>
      <Row>
        <Body style={tw`font-mono`}>{`sk-or-••••••••${info.last4}`}</Body>
        <View style={tw`flex-row items-center gap-1`}>
          <Icon name="check" color={colors.green} />
          <Body small mute>
            Works
          </Body>
        </View>
      </Row>
      {info.limit != null ? (
        <Body
          small
          mute
        >{`${dollars(info.limitRemaining ?? 0)} of its ${dollars(info.limit)} credit limit left, when checked on ${dateOf(info.checkedAt)}`}</Body>
      ) : (
        <Notice>This key has no credit limit. Set one on OpenRouter so it can't spend more than you mean it to.</Notice>
      )}
      <Body small mute>
        Kept in this iPhone's Keychain, on this device only.
      </Body>
      {removing ? (
        <Confirm
          action="Remove"
          onCancel={() => setRemoving(false)}
          onConfirm={async () => {
            await removeAIKey().catch(() => {});
            desk.setAIKeyInfo(null);
            setRemoving(false);
          }}
        >
          Remove the key from this iPhone? Writing with a model won't work until you paste one again.
        </Confirm>
      ) : (
        <Row style={tw`justify-start`}>
          <Button small title="Replace" onPress={() => setReplacing(true)} />
          <Button small kind="danger" title="Remove" onPress={() => setRemoving(true)} />
        </Row>
      )}
    </>
  );
}

/** The model to write with: one row per allowed model, with its price, and a check on the chosen one. */
function ModelPicker() {
  const { tw, colors } = useTw();
  const s = useMemo(() => looks(tw), [tw]);
  const desk = useDesk();
  const [prices, setPrices] = useState(cachedPrices);
  useEffect(() => {
    refreshPrices().then((p) => p && setPrices(p));
  }, []);
  return (
    <>
      <Body small mute>
        The model to write with, and what a Write with AI post usually costs with it.
      </Body>
      <View style={s.modelList} accessibilityRole="radiogroup">
        {MODELS.map((m, i) => {
          const chosen = m.id === desk.aiModel;
          return (
            <Pressable
              key={m.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: chosen }}
              onPress={() => desk.setAIModel(m.id)}
              style={i ? s.modelRow : s.modelRowFirst}
            >
              <View style={tw`flex-row items-center gap-2`}>
                <View style={tw`w-5`}>{chosen && <Icon name="check" color={colors.green} />}</View>
                <View style={tw`flex-1`}>
                  <Body style={chosen && s.modelChosen}>{m.label}</Body>
                  <Body small mute>
                    {priceText(m, prices)}
                  </Body>
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

/** The kept AI prompts: how many, shared as a zip of a .txt (the prompt) and a .json (the rest) for each, or cleared. */
function AIPrompts() {
  const { tw } = useTw();
  const [log, setLog] = useState(promptLog);
  const [busy, setBusy] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState(null);
  const n = log.length;

  async function share() {
    setBusy(true);
    setError(null);
    try {
      const files = Object.entries(promptFiles(log)).map(([name, text]) => [name, strToU8(text)]);
      await shareFile(`ai-prompts-${todayKey()}.zip`, zipSync(Object.fromEntries(files)));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel>
      <Label>AI prompts</Label>
      <Body small mute>
        Every prompt the sparkle and Write with AI send or copy is saved here with its inputs and, when it went to a
        model, the model, its reply and what it cost: test data for comparing models and prompts.
      </Body>
      {!n ? (
        <Body small mute>
          No prompts kept yet.
        </Body>
      ) : (
        <>
          <Body small>{`${n} prompt${n === 1 ? "" : "s"} kept since ${dateOf(log[0].at)}`}</Body>
          <Body small mute>{`Prompt version ${PROMPT_VERSION}`}</Body>
          {error && <Notice tone="problem">{error}</Notice>}
          {clearing ? (
            <Confirm
              action="Clear"
              onCancel={() => setClearing(false)}
              onConfirm={() => {
                clearPromptLog();
                setLog([]);
                setClearing(false);
              }}
            >
              {`Clear the ${n} kept prompt${n === 1 ? "" : "s"}? Share them first if you want them.`}
            </Confirm>
          ) : (
            <Row style={tw`justify-start`}>
              <Button small title={busy ? "Zipping…" : "Share as zip…"} disabled={busy} onPress={share} />
              <Button small kind="danger" title="Clear" onPress={() => setClearing(true)} />
            </Row>
          )}
        </>
      )}
    </Panel>
  );
}

export function SettingsScreen() {
  const { tw } = useTw();
  const desk = useDesk();
  return (
    <View style={tw`gap-3`}>
      <Panel>
        <Label>GitHub token</Label>
        {!canKeepToken ? (
          <Body small mute>
            The Claude app version of the Leash Log has no token: Push hands the changes to Claude Code, which commits
            them. The token is only for the iPhone app.
          </Body>
        ) : desk.tokenInfo ? (
          <SavedToken info={desk.tokenInfo} />
        ) : (
          <TokenForm />
        )}
      </Panel>
      {canKeepToken && (
        <Panel>
          <Label>OpenRouter</Label>
          {desk.aiKeyInfo ? <SavedAIKey info={desk.aiKeyInfo} /> : <AIKeyForm />}
          <ModelPicker />
        </Panel>
      )}
      <AIPrompts />
      <Panel>
        <Label>Commits</Label>
        <Body small mute>
          {canKeepToken
            ? `Author: ${AUTHOR.name} · pushed to the ${BRANCH} branch, which lands on main after its checks.`
            : "Author: Mike Olund (Claude app) · committed by Claude Code, straight to main."}
        </Body>
        {/* the formats this build writes (lib/format.js): it can't push over a file a newer build wrote in a higher one */}
        <Body small mute>
          {`Writes status.yaml in format ${WRITES["status.yaml"]} and gantry-cycles.yaml in format ${WRITES["gantry-cycles.yaml"]}.`}
        </Body>
      </Panel>
    </View>
  );
}
