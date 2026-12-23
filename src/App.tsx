// Picks the screen: welcome when there is no account, the main window once it is open.
import { createResource, createSignal, For, Match, Show, Switch } from "solid-js";
import { api, errorText } from "./api";
import { Onboarding } from "./screens/Onboarding";
import { Main } from "./screens/Main";

export function App() {
  const [status, { refetch }] = createResource(async () => {
    const s = await api.status();
    if (s.account && !s.open) {
      await api.openAccount();
      return api.status();
    }
    return s;
  });

  return (
    <Switch fallback={<p class="empty muted">Opening Veasna Lite…</p>}>
      <Match when={status.error}>
        <main class="onboarding">
          <div class="card" role="alert">
            <h1>Veasna Lite couldn't open your account</h1>
            <p>{errorText(status.error)}</p>
            <button class="primary" onClick={() => refetch()}>
              Try again
            </button>
            <OtherAccounts opened={() => refetch()} />
          </div>
        </main>
      </Match>
      <Match when={status()}>
        {(s) => (
          // Keyed on the account: another account starts a fresh window, a refresh of the same one doesn't.
          <Show when={s().open && s().fingerprint} keyed fallback={<Onboarding done={() => refetch()} />}>
            <Main status={s()} refreshStatus={() => refetch()} />
          </Show>
        )}
      </Match>
    </Switch>
  );
}

/** When the current account can't be opened: the other accounts on this computer still can. */
function OtherAccounts(props: { opened: () => void }) {
  const [profiles] = createResource(() => api.listProfiles().catch(() => []));
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const others = () => (profiles() ?? []).filter((p) => !p.active);
  const switchTo = async (id: string) => {
    setError("");
    setBusy(true);
    try {
      await api.switchProfile(id);
      props.opened();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Show when={others().length > 0}>
      <h2>Other accounts on this computer</h2>
      <div class="row wrap">
        <For each={others()}>
          {(p) => (
            <button type="button" disabled={busy()} onClick={() => void switchTo(p.id)}>
              Open {p.name || "unnamed account"}
            </button>
          )}
        </For>
      </div>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
    </Show>
  );
}
