const AgentDecisionLog = require("../model/agent-decision-log-model");

class AgentDecisionLogRepository {
  async createLog(data) {
    return await AgentDecisionLog.create(data);
  }

  async getRecentLogs({ limit = 50, refundDecision = null, orderId = null } = {}) {
    const query = {};
    if (refundDecision) query.refundDecision = refundDecision;
    if (orderId) query.orderId = orderId;
    return await AgentDecisionLog.find(query)
      .sort({ createdAt: -1 })
      .limit(Math.min(200, Math.max(1, Number(limit) || 50)));
  }
}

module.exports = AgentDecisionLogRepository;
