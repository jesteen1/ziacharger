import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const driverReportSchema = new Schema(
  {
    reportId: { type: String, required: true, unique: true, index: true, trim: true },
    stationId: { type: String, required: true, index: true },
    stationName: { type: String, required: true, trim: true },
    worked: { type: Boolean, required: true },
    time: { type: String, default: "Just now" },

    // Reporter + location captured when the report was submitted.
    reporterName: { type: String, default: "", trim: true },
    reporterEmail: { type: String, default: "", lowercase: true, trim: true },
    lat: { type: Number },
    lng: { type: Number },
    accuracy: { type: Number },
    distanceMeters: { type: Number },
    // True when the reporter was within REPORT_RADIUS_M (50 m) and the report
    // counted toward the 10-report fault threshold.
    counted: { type: Boolean, default: false },
    // India calendar day (YYYY-MM-DD) — one report per user per station per day.
    dayKey: { type: String, default: "" },
  },
  { timestamps: true, collection: "driverreports" }
);

export type DriverReportDocument = InferSchemaType<typeof driverReportSchema>;

export const DriverReport =
  (models.DriverReport as Model<DriverReportDocument> | undefined) ||
  model<DriverReportDocument>("DriverReport", driverReportSchema);

export default DriverReport;
