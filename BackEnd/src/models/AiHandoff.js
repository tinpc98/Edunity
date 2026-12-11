const mongoose = require("mongoose");
const { Schema } = mongoose;

/** A chat user asked for a person: the summary they reviewed and sent, waiting for an admin. */
const aiHandoffSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    role: { type: String, required: true },
    summary: { type: String, required: true, maxlength: 3000 },
    status: { type: String, enum: ["OPEN", "RESOLVED"], default: "OPEN" },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    resolvedAt: { type: Date, default: null },
    reply: { type: String, default: null },
  },
  { timestamps: true }
);

aiHandoffSchema.index({ status: 1, createdAt: -1 });
aiHandoffSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model("AiHandoff", aiHandoffSchema);
