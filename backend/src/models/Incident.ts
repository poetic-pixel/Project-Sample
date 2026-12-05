import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type {
  Incident,
  IncidentAnalysis,
  IncidentSeverity,
  IncidentStatus,
  TriggerMetric,
} from '../types';
import { DEFAULT_SERVICE_NAME } from './MetricSnapshot';

export interface IncidentDocument extends Document {
  title: string;
  description: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  service: string;
  triggerMetric: TriggerMetric;
  observedValue: number;
  thresholdValue: number;
  analysis?: IncidentAnalysis;
  createdAt: Date;
  updatedAt: Date;
}

const incidentAnalysisSchema = new Schema<IncidentAnalysis>(
  {
    summary: { type: String, required: true },
    probableCause: { type: String, required: true },
    recommendations: { type: [String], required: true, default: [] },
  },
  { _id: false }
);

const incidentSchema = new Schema<IncidentDocument>(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    severity: {
      type: String,
      required: true,
      enum: ['warning', 'critical'],
    },
    status: {
      type: String,
      required: true,
      enum: ['open', 'investigating', 'resolved'],
      default: 'open',
    },
    service: {
      type: String,
      required: true,
      default: DEFAULT_SERVICE_NAME,
      trim: true,
    },
    triggerMetric: {
      type: String,
      required: true,
      enum: ['cpuPercent', 'memoryPercent', 'latencyMs', 'errorRatePercent'],
    },
    observedValue: { type: Number, required: true },
    thresholdValue: { type: Number, required: true },
    analysis: {
      type: incidentAnalysisSchema,
      required: false,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Indexes on timestamps, incident status, and compound index for duplicate-open-incident prevention
incidentSchema.index({ createdAt: -1 });
incidentSchema.index({ status: 1, updatedAt: -1 });
incidentSchema.index({ service: 1, triggerMetric: 1, status: 1 });

export function toIncidentDTO(doc: {
  _id: unknown;
  title: string;
  description: string;
  severity: IncidentSeverity;
  status: IncidentStatus;
  service: string;
  triggerMetric: TriggerMetric;
  observedValue: number;
  thresholdValue: number;
  analysis?: IncidentAnalysis;
  createdAt: Date | string;
  updatedAt: Date | string;
}): Incident {
  const dto: Incident = {
    id: String(doc._id),
    title: doc.title,
    description: doc.description,
    severity: doc.severity,
    status: doc.status,
    service: doc.service,
    triggerMetric: doc.triggerMetric,
    observedValue: doc.observedValue,
    thresholdValue: doc.thresholdValue,
    createdAt:
      doc.createdAt instanceof Date
        ? doc.createdAt.toISOString()
        : new Date(doc.createdAt).toISOString(),
    updatedAt:
      doc.updatedAt instanceof Date
        ? doc.updatedAt.toISOString()
        : new Date(doc.updatedAt).toISOString(),
  };

  if (doc.analysis) {
    dto.analysis = {
      summary: doc.analysis.summary,
      probableCause: doc.analysis.probableCause,
      recommendations: [...doc.analysis.recommendations],
    };
  }

  return dto;
}

export const IncidentModel: Model<IncidentDocument> =
  (mongoose.models.Incident as Model<IncidentDocument>) ||
  mongoose.model<IncidentDocument>('Incident', incidentSchema);
