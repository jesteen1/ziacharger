import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

const districtSchema = new Schema(
  {
    district: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lng: { type: Number, required: true, min: -180, max: 180 },
  },
  { timestamps: true, collection: "districts" }
);

export type DistrictDocument = InferSchemaType<typeof districtSchema>;

export const District =
  (models.District as Model<DistrictDocument> | undefined) ||
  model<DistrictDocument>("District", districtSchema);

export default District;
