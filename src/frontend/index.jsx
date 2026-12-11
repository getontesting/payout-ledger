import React, { useCallback, useEffect, useMemo, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  Heading,
  Inline,
  Label,
  List,
  ListItem,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  useProductContext,
} from "@forge/react";
import { invoke } from "@forge/bridge";

const EMPTY_CORRIDOR = { id: "", source: "", settlement: "", rate: "", feePercent: "0" };

// UI Kit 2 inputs report a serialisable event, not the raw value.
function eventValue(event) {
  return event?.target?.value ?? "";
}

// A labelled text input. UI Kit 2 has no `label` prop on Textfield, so the
// Label is a separate element tied to the input by id.
function Field({ id, label, value, onChange, placeholder }) {
  return (
    <Stack space="space.050">
      <Label labelFor={id}>{label}</Label>
      <Textfield
        id={id}
        name={id}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(eventValue(event))}
      />
    </Stack>
  );
}

function Note({ message, appearance = "error", title }) {
  if (!message) return null;
  return (
    <SectionMessage appearance={appearance} title={title ?? (appearance === "error" ? "Could not continue" : "Done")}>
      <Text>{message}</Text>
    </SectionMessage>
  );
}

function CorridorRow({ corridor, index, onChange, onRemove }) {
  const field = (name, label, placeholder) => (
    <Field
      id={`corridor-${index}-${name}`}
      label={label}
      value={corridor[name] ?? ""}
      placeholder={placeholder}
      onChange={(value) => onChange(index, name, value)}
    />
  );
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="end">
        {field("id", "ID", "idrx")}
        {field("source", "Source", "USDT")}
        {field("settlement", "Settlement", "IDRX")}
      </Inline>
      <Inline space="space.100" alignBlock="end">
        {field("rate", "Rate (settlement per 1 source)", "16325.5")}
        {field("feePercent", "Fee %", "0.25")}
        <Button appearance="subtle" onClick={() => onRemove(index)}>
          Remove
        </Button>
      </Inline>
    </Stack>
  );
}

function CorridorsTab({ corridors, setCorridors, onSave, saving }) {
  const update = (index, name, value) => {
    setCorridors(corridors.map((corridor, i) => (i === index ? { ...corridor, [name]: value } : corridor)));
  };
  const remove = (index) => setCorridors(corridors.filter((_, i) => i !== index));

  return (
    <Stack space="space.200">
      <Text>
        One corridor per settlement currency. The rate is quoted as settlement units per 1 source
        unit, exactly as an FX quote returns it.
      </Text>
      {corridors.map((corridor, index) => (
        <Box key={index} padding="space.100">
          <CorridorRow corridor={corridor} index={index} onChange={update} onRemove={remove} />
        </Box>
      ))}
      <ButtonGroup>
        <Button onClick={() => setCorridors([...corridors, { ...EMPTY_CORRIDOR }])}>Add corridor</Button>
        <Button appearance="primary" onClick={onSave} isDisabled={saving}>
          Save corridors
        </Button>
      </ButtonGroup>
    </Stack>
  );
}

function PlanTab({ issueKey, corridors, plan, setPlan, onSaved }) {
  const [csv, setCsv] = useState("");
  const [rows, setRows] = useState([]);
  // A saved plan has the same display shape as a fresh preview, so reopening
  // the issue shows the last saved plan instead of an empty panel.
  const [preview, setPreview] = useState(plan ?? null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [txHash, setTxHash] = useState("");
  const [txRecipient, setTxRecipient] = useState("");
  const [txAmount, setTxAmount] = useState("");

  const run = useCallback(async (resolver, payload) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await invoke(resolver, payload);
      if (!result?.ok) {
        setError(result?.error ?? "The resolver returned no result");
        return null;
      }
      return result;
    } catch (invokeError) {
      setError(String(invokeError?.message ?? invokeError));
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const parseCsv = async () => {
    const result = await run("parseCsv", { text: csv });
    if (result) {
      setRows(result.rows);
      setNotice(`${result.rows.length} payout rows parsed`);
    }
  };

  const previewPlan = async () => {
    const result = await run("previewPlan", {
      corridors,
      payouts: rows.map((row) => ({
        recipient: row.recipient,
        amount: row.amount,
        corridor: row.corridor || corridors[0]?.id,
        label: row.label,
      })),
    });
    if (result) setPreview({ ...result.plan, summary: result.summary });
  };

  const savePlan = async () => {
    if (!preview) return;
    const result = await run("savePlan", { plan: preview });
    if (result) {
      setPlan(preview);
      setNotice(`Plan saved at ${result.savedAt}`);
      onSaved?.();
    }
  };

  const exportCsv = async () => {
    if (!preview) return;
    const result = await run("exportCsv", { lines: preview.lines });
    if (result) {
      setNotice(`Exported CSV:\n${result.csv}`);
    }
  };

  const recordPayout = async () => {
    const result = await run("recordPayout", {
      txHash,
      recipient: txRecipient,
      amount: txAmount,
    });
    if (result) {
      setNotice(
        result.commented
          ? "Payout recorded and commented on the Jira issue"
          : "Payout recorded, but the Jira comment could not be created (check issue permissions)",
      );
      setTxHash("");
      onSaved?.();
    }
  };

  const tableRows = useMemo(
    () =>
      (preview?.lines ?? []).map((line, index) => ({
        key: String(index),
        cells: [
          line.label,
          line.recipient,
          line.corridor,
          line.amountText,
          line.gross,
          line.fee,
          line.settled,
        ],
      })),
    [preview],
  );

  return (
    <Stack space="space.200">
      <Note message={error} />
      <Note message={notice} appearance="success" />

      <Heading size="small">1. Payout batch</Heading>
      <Text>
        Paste a CSV with a header row. Accepted columns: recipient (or address / wallet), amount,
        corridor (optional) and label (optional).
      </Text>
      <Stack space="space.050">
        <Label labelFor="payout-csv">Payout CSV</Label>
        <TextArea
          id="payout-csv"
          name="payout-csv"
          value={csv}
          onChange={(event) => setCsv(eventValue(event))}
          placeholder={"recipient,amount,corridor,label\n0xabc...,25,idrx,Alice"}
        />
      </Stack>
      <Button onClick={parseCsv} isDisabled={busy || csv.trim() === ""}>
        Parse CSV
      </Button>

      {rows.length > 0 && (
        <SectionMessage appearance="information" title={`${rows.length} rows ready`}>
          <Text>
            First row: {rows[0].recipient} · {rows[0].amount} · {rows[0].corridor || "default corridor"}
          </Text>
        </SectionMessage>
      )}

      <Heading size="small">2. Preview</Heading>
      <Button appearance="primary" onClick={previewPlan} isDisabled={busy || rows.length === 0}>
        Build preview
      </Button>

      {preview && (
        <Stack space="space.100">
          <Text weight="bold">{preview.summary}</Text>
          <DynamicTable
            head={{
              cells: ["Label", "Recipient", "Corridor", "Source amount", "Gross", "Fee", "Settled"],
            }}
            rows={tableRows}
            rowsPerPage={10}
            isFixedSize
            caption="Converted payouts"
          />
          <Heading size="small">Per recipient</Heading>
          <List>
            {preview.byRecipient.map((entry) => (
              <ListItem key={entry.recipient}>
                {entry.total} {preview.settlement} → {entry.recipient}
              </ListItem>
            ))}
          </List>
          <ButtonGroup>
            <Button onClick={savePlan} isDisabled={busy || !issueKey}>
              Save plan to issue
            </Button>
            <Button onClick={exportCsv} isDisabled={busy}>
              Export CSV
            </Button>
          </ButtonGroup>
          {!issueKey && (
            <SectionMessage appearance="warning" title="Not attached to an issue">
              <Text>Open this app from a Jira issue to save a plan and record payouts.</Text>
            </SectionMessage>
          )}
        </Stack>
      )}

      <Heading size="small">3. Record a sent payout</Heading>
      <Text>
        After a transaction confirms on Celo, record it here. The app stores it and comments on the
        issue with a CeloScan link.
      </Text>
      <Field id="tx-hash" label="Transaction hash" value={txHash} onChange={setTxHash} placeholder="0x…" />
      <Inline space="space.100" alignBlock="end">
        <Field id="tx-recipient" label="Recipient" value={txRecipient} onChange={setTxRecipient} placeholder="0x…" />
        <Field id="tx-amount" label="Amount" value={txAmount} onChange={setTxAmount} placeholder="25 IDRX" />
      </Inline>
      <Button
        onClick={recordPayout}
        isDisabled={busy || !issueKey || txHash === "" || txRecipient === "" || txAmount === ""}
      >
        Record payout
      </Button>
    </Stack>
  );
}

function HistoryTab({ history }) {
  if (!history || history.length === 0) {
    return <Text>No activity yet. Saved plans and recorded payouts appear here.</Text>;
  }
  return (
    <List>
      {[...history].reverse().map((entry, index) => (
        <ListItem key={index}>
          <Text>
            {entry.at} · {entry.action}
            {entry.txHash ? ` · ${entry.txHash}` : ""}
            {entry.summary ? ` · ${entry.summary}` : ""}
          </Text>
        </ListItem>
      ))}
    </List>
  );
}

const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key ?? null;

  const [loading, setLoading] = useState(true);
  const [corridors, setCorridors] = useState([]);
  const [plan, setPlan] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const result = await invoke("getContext");
        if (cancelled) return;
        if (!result?.ok) {
          setError(result?.error ?? "Could not load app context");
        } else {
          setCorridors(result.corridors ?? []);
          setPlan(result.plan ?? null);
          setHistory(result.history ?? []);
        }
      } catch (loadError) {
        if (!cancelled) setError(String(loadError?.message ?? loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const saveCorridors = async () => {
    setSaving(true);
    setError("");
    try {
      const result = await invoke("saveCorridors", { corridors });
      if (!result?.ok) setError(result?.error ?? "Could not save corridors");
    } catch (saveError) {
      setError(String(saveError?.message ?? saveError));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.200">
        <Spinner label="Loading payout ledger" />
      </Box>
    );
  }

  return (
    <Box padding="space.200">
      <Stack space="space.200">
        <Heading size="medium">Payout Ledger{issueKey ? ` · ${issueKey}` : ""}</Heading>
        <Note message={error} />
        <Tabs id="payout-ledger-tabs">
          <TabList>
            <Tab>Plan</Tab>
            <Tab>Corridors</Tab>
            <Tab>History</Tab>
          </TabList>
          <TabPanel>
            <PlanTab
              issueKey={issueKey}
              corridors={corridors}
              plan={plan}
              setPlan={setPlan}
              onSaved={() => setReloadKey((key) => key + 1)}
            />
          </TabPanel>
          <TabPanel>
            <CorridorsTab
              corridors={corridors}
              setCorridors={setCorridors}
              onSave={saveCorridors}
              saving={saving}
            />
          </TabPanel>
          <TabPanel>
            <HistoryTab history={history} />
          </TabPanel>
        </Tabs>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
