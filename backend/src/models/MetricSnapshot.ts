import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { MetricSnapshot } from '../types';

export const DEFAULT_SERVICE_NAME = 'sentinel-demo-service';

export interface MetricSnapshotDocument extends Document {
  timestamp: Date;
  service: string;
  cpuPercent: number;
  memoryPercent: number;
  latencyMs: number;
  errorRatePercent: number;
  requestsPerMinute: number;
}

const metricSnapshotSchema = new Schema<MetricSnapshotDocument>(
  {
    timestamp: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
    service: {
      type: String,
      required: true,
      default: DEFAULT_SERVICE_NAME,
      trim: true,
    },
    cpuPercent: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    memoryPercent: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    latencyMs: {
      type: Number,
      required: true,
      min: 0,
    },
    errorRatePercent: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    requestsPerMinute: {
      type: Number,
      required: true,
      min: 0,
    },
  },
  {
    versionKey: false,
  }
);

metricSnapshotSchema.index({ timestamp: -1 });
metricSnapshotSchema.index({ service: 1, timestamp: -1 });

export function toMetricSnapshotDTO(doc: {
  timestamp: Date | string;
  service: string;
  cpuPercent: number;
  memoryPercent: number;
  latencyMs: number;
  errorRatePercent: number;
  requestsPerMinute: number;
}): MetricSnapshot {
  return {
    timestamp:
      doc.timestamp instanceof Date
        ? doc.timestamp.toISOString()
        : new Date(doc.timestamp).toISOString(),
    service: doc.service,
    cpuPercent: doc.cpuPercent,
    memoryPercent: doc.memoryPercent,
    latencyMs: doc.latencyMs,
    errorRatePercent: doc.errorRatePercent,
    requestsPerMinute: doc.requestsPerMinute,
  };
}

export const MetricSnapshotModel: Model<MetricSnapshotDocument> =
  (mongoose.models.MetricSnapshot as Model<MetricSnapshotDocument>) ||
  mongoose.model<MetricSnapshotDocument>('MetricSnapshot', metricSnapshotSchema);
