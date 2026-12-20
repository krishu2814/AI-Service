const state = {
  requestsByDecision: {
    AUTO_APPROVED: 0,
    ESCALATED_TO_HUMAN: 0,
    DENIED: 0,
    INFO_ONLY: 0,
  },
  strippedCitationsTotal: 0,
  latencyMsSum: 0,
  latencyCount: 0,
};

const recordSupportDecision = ({ decision = "INFO_ONLY", strippedCount = 0, latencyMs = 0 }) => {
  const key = state.requestsByDecision[decision] !== undefined ? decision : "INFO_ONLY";
  state.requestsByDecision[key] += 1;
  state.strippedCitationsTotal += Number(strippedCount || 0);
  if (Number.isFinite(latencyMs) && latencyMs >= 0) {
    state.latencyMsSum += latencyMs;
    state.latencyCount += 1;
  }
};

const renderPrometheusMetrics = () => {
  const lines = [
    "# HELP support_agent_requests_total Total support & refund agent decisions by outcome.",
    "# TYPE support_agent_requests_total counter",
    ...Object.entries(state.requestsByDecision).map(
      ([decision, count]) => `support_agent_requests_total{decision="${decision}"} ${count}`
    ),
    "# HELP support_agent_stripped_citations_total Total hallucinated or unretrieved policy citations stripped.",
    "# TYPE support_agent_stripped_citations_total counter",
    `support_agent_stripped_citations_total ${state.strippedCitationsTotal}`,
    "# HELP support_agent_latency_ms_sum Cumulative support agent response latency in milliseconds.",
    "# TYPE support_agent_latency_ms_sum counter",
    `support_agent_latency_ms_sum ${state.latencyMsSum}`,
    "# HELP support_agent_latency_ms_count Number of timed support agent invocations.",
    "# TYPE support_agent_latency_ms_count counter",
    `support_agent_latency_ms_count ${state.latencyCount}`,
  ];
  return lines.join("\n") + "\n";
};

module.exports = {
  recordSupportDecision,
  renderPrometheusMetrics,
};
