import React, { useCallback, useEffect, useState } from "react";
import ForgeReconciler, {
  Text,
  Heading,
  Spinner,
  Badge,
  Button,
  Card,
  Stack,
  useProductContext,
} from "@forge/react";
import { invoke } from "@forge/bridge";

const VERDICT_APPEARANCE = {
  COMPLIANT: "success",
  PARTIAL: "warning",
  NO_POLICY: "warning",
  NON_COMPLIANT: "danger",
};

const RISK_APPEARANCE = {
  LOW: "success",
  MEDIUM: "warning",
  HIGH: "danger",
};

const ComplianceStatus = ({ verdict }) => (
  <Badge appearance={VERDICT_APPEARANCE[verdict] || "default"}>
    {verdict || "UNKNOWN"}
  </Badge>
);

const RiskBadge = ({ riskLevel }) =>
  riskLevel ? (
    <Badge appearance={RISK_APPEARANCE[riskLevel] || "default"}>
      Risk: {riskLevel}
    </Badge>
  ) : null;

const App = () => {
  const context = useProductContext();
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const runCheck = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!context?.extension?.issue?.id) {
        setError("No issue context available.");
        return;
      }
      // Runs the real check via the panel resolver (same logic as the trigger).
      const res = await invoke("resolver");
      if (res?.error) throw new Error(res.error);
      setResult(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [context]);

  useEffect(() => {
    if (context) runCheck();
  }, [context, runCheck]);

  if (loading) return <Spinner label="Checking compliance..." />;
  if (error) return <Text color="error">{error}</Text>;
  if (!result) return null;

  // Use the resolver's server timestamp, not the client clock.
  const checkedAt = result.timestamp
    ? new Date(result.timestamp).toLocaleString()
    : null;

  return (
    <Card>
      <Stack direction="vertical" spacing="dense">
        <Heading level="h3">RovoGuard Compliance Report</Heading>
        <Stack direction="horizontal" spacing="dense">
          <ComplianceStatus verdict={result.verdict} />
          <RiskBadge riskLevel={result.riskLevel} />
        </Stack>
        <Text spacing="tight">
          <strong>Findings:</strong>
        </Text>
        {(result.findings || []).map((f, i) => (
          <Text key={i} spacing="tight" color="default">
            • {f}
          </Text>
        ))}
        {result.policyOwner && (
          <Text spacing="tight">
            Policy owner (Teamwork Graph): <strong>{result.policyOwner}</strong>
          </Text>
        )}
        {result.recommendedAction && result.recommendedAction !== "none" && (
          <Text spacing="tight">
            Recommended action: <strong>{result.recommendedAction}</strong>
          </Text>
        )}
        {checkedAt && (
          <Text spacing="tight" fontSize="smaller" color="subtle">
            Last checked: {checkedAt}
          </Text>
        )}
        <Button text="Re-run check" onClick={runCheck} isDisabled={loading} />
      </Stack>
    </Card>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
