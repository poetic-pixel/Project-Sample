import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { RecoveryActionId } from '../types';
import { DEFAULT_SERVICE_NAME } from './MetricSnapshot';

export interface SimulatedRecoveryRecordDocument extends Document {
  incidentId: mongoose.Types.ObjectId | string;
  service: string;
  actionId: RecoveryActionId;
  status: 'simulated';
  message: string;
  verified: boolean;
  approvedAt: Date;
}

const simulatedRecoveryRecordSchema = new Schema<SimulatedRecoveryRecordDocument>(
  {
    incidentId: {
      type: Schema.Types.ObjectId,
      ref: 'Incident',
      required: true,
    },
    service: {
      type: String,
      required: true,
      default: DEFAULT_SERVICE_NAME,
      trim: true,
    },
    actionId: {
      type: String,
      required: true,
      enum: ['clear_demo_cache', 'scale_demo_worker', 'restart_demo_service'],
    },
    status: {
      type: String,
      required: true,
      enum: ['simulated'],
      default: 'simulated',
    },
    message: {
      type: String,
      required: true,
    },
    verified: {
      type: Boolean,
      required: true,
      default: true,
    },
    approvedAt: {
      type: Date,
      required: true,
      default: () => new Date(),
    },
  },
  {
    versionKey: false,
  }
);

simulatedRecoveryRecordSchema.index({ incidentId: 1, approvedAt: -1 });
simulatedRecoveryRecordSchema.index({ approvedAt: -1 });

export const SimulatedRecoveryRecordModel: Model<SimulatedRecoveryRecordDocument> =
  (mongoose.models.SimulatedRecoveryRecord as Model<SimulatedRecoveryRecordDocument>) ||
  mongoose.model<SimulatedRecoveryRecordDocument>(
    'SimulatedRecoveryRecord',
    simulatedRecoveryRecordSchema
  );
