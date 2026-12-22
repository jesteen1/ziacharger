import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, index: true, lowercase: true, trim: true },
    role: { type: String, enum: ["user", "maintenance"], default: "user" },
    emailVerified: { type: Boolean, default: false },
    verificationExpiresAt: { type: Number },
    passwordHash: { type: String, required: true, select: false },
    otpHash: { type: String, select: false },
    otpExpiresAt: { type: Number },
    otpAttempts: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "users" }
);

export type UserDocument = InferSchemaType<typeof userSchema>;

export const User =
  (models.User as Model<UserDocument> | undefined) ||
  model<UserDocument>("User", userSchema);

export default User;
