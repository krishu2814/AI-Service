const mongoose = require("mongoose");

const agentDecisionLogSchema = new mongoose.Schema(
  {
    correlationId: { type: String, index: true },
    sessionId: { type: String, index: true },
    userId: { type: String, required: true, index: true },
    agentType: { type: String, default: "SUPPORT_REFUND", index: true },
    promptVersion: { type: String, default: "support-refund-v1" },
    model: { type: String },
    userMessageRedacted: { type: String },
    toolsUsed: [
      {
        toolName: { type: String },
        status: { type: String },
      },
    ],
    retrievedPolicyIds: [{ type: String }],
    verifiedCitations: [
      {
        policyId: { type: String },
        section: { type: String },
        title: { type: String },
        version: { type: String },
      },
    ],
    strippedHallucinatedPolicyIds: [{ type: String }],
    refundDecision: {
      type: String,
      enum: ["AUTO_APPROVED", "ESCALATED_TO_HUMAN", "DENIED", "INFO_ONLY"],
      default: "INFO_ONLY",
      index: true,
    },
    returnId: { type: String },
    orderId: { type: String, index: true },
    computedAmount: { type: Number },
    currency: { type: String },
    reasonCode: { type: String },
    ruleEvaluations: { type: mongoose.Schema.Types.Mixed, default: [] },
    iterations: { type: Number, default: 1 },
    latencyMs: { type: Number },
  },
  { timestamps: true }
);

agentDecisionLogSchema.index({ createdAt: -1 });

const AgentDecisionLog = mongoose.model("AgentDecisionLog", agentDecisionLogSchema);

module.exports = AgentDecisionLog;
