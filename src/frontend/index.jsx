import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Text,
  Heading,
  Spinner,
  Badge,
  Card,
  Stack,
  useProductContext,
} from "@forge/react";
import { requestJira } from "@forge/bridge";

const ComplianceStatus = ({ verdict }) => {
  const appearance =
    verdict === "COMPLIANT"
      ? "success"
      : verdict === "PARTIAL" || verdict === "NO_POLICY"
      ? "warning"
      : verdict === "NON_COMPLIANT"
      ? "danger"
      : "default";
  return <Badge appearance={appearance}>{verdict || "UNKNOWN"}</Badge>;
};

const App = () => {
  const context = useProductContext();
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const checkCompliance = async () => {
      try {
        const issueId = context?.extension?.issue?.id;
        if (!issueId) {
          setError("No issue context available.");
          setLoading(false);
          return;
        }
        // In the full build this calls a resolver that runs the Rovo agent.
        // For demo, fetch the issue and show a placeholder report.
        const res = await requestJira(`/rest/api/3/issue/${issueId}`, {
          headers: { Accept: "application/json" },
        });
        if (!res.ok) throw new Error(`Jira request failed: ${res.status}`);
        const data = await res.json();
        setResult({
          verdict: "PARTIAL",
          findings: [
            "Policy SEC-001: Missing data classification field",
            "Policy DEV-003: Acceptance criteria incomplete",
          ],
        });
        setLoading(false);
      } catch (err) {
        setError(err.message);
        setLoading(false);
      }
    };

    if (context) checkCompliance();
  }, [context]);

  if (loading) return <Spinner label="Checking compliance..." />;
  if (error) return <Text color="error">{error}</Text>;

  return (
    <Card>
      <Stack direction="vertical" spacing="dense">
        <Heading level="h3">RovoGuard Compliance Report</Heading>
        <ComplianceStatus verdict={result?.verdict} />
        <Text spacing="tight">
          <strong>Findings:</strong>
        </Text>
        {result?.findings?.map((f, i) => (
          <Text key={i} spacing="tight" color="default">
            • {f}
          </Text>
        ))}
        <Text spacing="tight" fontSize="smaller" color="subtle">
          Last checked: {new Date().toLocaleString()}
        </Text>
      </Stack>
    </Card>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
