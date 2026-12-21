import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const ticketSchema = new Schema(
  {
    ticketId: { type: String, required: true, unique: true, index: true, trim: true },
    stationId: { type: String, required: true, index: true },
    stationName: { type: String, required: true, trim: true },
    issue: { type: String, required: true },
    source: {
      type: String,
      enum: ["Auto (Fault Status)", "Driver Report"],
      required: true,
    },
    status: {
      type: String,
      enum: ["Open", "In Progress", "Resolved"],
      default: "Open",
    },
    time: { type: String, default: "Just now" },

    // Who raised the ticket: a customer (last reporter at the charger), the
    // maintenance staff (station marked Faulty/Offline from the console), or
    // seeded demo data.
    raiserType: { type: String, enum: ["customer", "staff", "demo"], default: "demo" },
    raiserName: { type: String, default: "", trim: true },
    raiserEmail: { type: String, default: "", lowercase: true, trim: true },
    raisedAt: { type: String, default: "" },

    // Closure audit: only a logged-in maintenance user with live GPS can close.
    closedByName: { type: String, default: "", trim: true },
    closedByEmail: { type: String, default: "", lowercase: true, trim: true },
    closedAt: { type: String, default: "" },
    closeLat: { type: Number },
    closeLng: { type: Number },
    closeAccuracy: { type: Number },
    thankYouSent: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "tickets" }
);

export type TicketDocument = InferSchemaType<typeof ticketSchema>;

export const Ticket =
  (models.Ticket as Model<TicketDocument> | undefined) ||
  model<TicketDocument>("Ticket", ticketSchema);

export default Ticket;
