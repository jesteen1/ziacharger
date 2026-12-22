import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const stationSchema = new Schema(
  {
    stationId: { type: String, required: true, unique: true, index: true, trim: true },
    name: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    state: { type: String, default: "", trim: true },
    address: { type: String, required: true, trim: true },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    connector: {
      type: String,
      enum: ["CCS2", "Type 2", "CHAdeMO", "Tesla Supercharger"],
      required: true,
    },
    powerKw: { type: Number, required: true, min: 0 },
    pricePerKwh: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ["Available", "Charging", "Faulty", "Offline"],
      default: "Available",
    },
    lastUpdated: { type: String, default: "Just now" },
    reportsCount: {
      working: { type: Number, default: 0 },
      faulty: { type: Number, default: 0 },
    },
  },
  { timestamps: true, collection: "stations" }
);

export type StationDocument = InferSchemaType<typeof stationSchema>;

export const Station =
  (models.Station as Model<StationDocument> | undefined) ||
  model<StationDocument>("Station", stationSchema);

export default Station;
