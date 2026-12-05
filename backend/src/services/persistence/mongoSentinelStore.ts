import mongoose from 'mongoose';
import { IncidentModel, toIncidentDTO } from '../../models/Incident';
import { MetricSnapshotModel, toMetricSnapshotDTO } from '../../models/MetricSnapshot';
import { SimulatedRecoveryRecordModel } from '../../models/SimulatedRecoveryRecord';
import type {
  Incident,
  IncidentAnalysis,
  IncidentStatus,
  MetricSnapshot,
  TriggerMetric,
} from '../../types';
import type {
  CreateIncidentInput,
  CreateRecoveryRecordInput,
  SentinelStore,
  SimulatedRecoveryAudit,
  UpdateIncidentInput,
  UpdateIncidentStatusInput,
} from './sentinelStore';

export class MongoSentinelStore implements SentinelStore {
  async getLatestMetricSnapshot(): Promise<MetricSnapshot | null> {
    const doc = await MetricSnapshotModel.findOne().sort({ timestamp: -1 }).lean();
    return doc ? toMetricSnapshotDTO(doc) : null;
  }

  async getMetricSnapshotsSince(since: Date): Promise<MetricSnapshot[]> {
    const docs = await MetricSnapshotModel.find({ timestamp: { $gte: since } })
      .sort({ timestamp: 1 })
      .lean();
    return docs.map(toMetricSnapshotDTO);
  }

  async insertMetricSnapshot(snapshot: MetricSnapshot): Promise<MetricSnapshot> {
    const created = await MetricSnapshotModel.create({
      ...snapshot,
      timestamp: new Date(snapshot.timestamp),
    });
    return toMetricSnapshotDTO(created.toObject());
  }

  async countOpenIncidents(): Promise<number> {
    return IncidentModel.countDocuments({ status: 'open' });
  }

  async listIncidents(status?: IncidentStatus, limit = 100): Promise<Incident[]> {
    const filter = status ? { status } : {};
    const docs = await IncidentModel.find(filter)
      .sort({ updatedAt: -1, createdAt: -1 })
      .limit(limit)
      .lean();
    return docs.map(toIncidentDTO);
  }

  async getIncidentById(id: string): Promise<Incident | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return null;
    }
    const doc = await IncidentModel.findById(id).lean();
    return doc ? toIncidentDTO(doc) : null;
  }

  async findOpenIncident(service: string, triggerMetric: TriggerMetric): Promise<Incident | null> {
    const doc = await IncidentModel.findOne({
      service,
      triggerMetric,
      status: 'open',
    })
      .sort({ updatedAt: -1 })
      .lean();
    return doc ? toIncidentDTO(doc) : null;
  }

  async createIncident(input: CreateIncidentInput): Promise<Incident> {
    const doc = await IncidentModel.create(input);
    return toIncidentDTO(doc.toObject());
  }

  async updateIncidentDetails(id: string, input: UpdateIncidentInput): Promise<Incident | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return null;
    }
    const doc = await IncidentModel.findByIdAndUpdate(
      id,
      {
        $set: {
          title: input.title,
          description: input.description,
          severity: input.severity,
          observedValue: input.observedValue,
          thresholdValue: input.thresholdValue,
        },
      },
      { new: true }
    ).lean();
    return doc ? toIncidentDTO(doc) : null;
  }

  async updateIncidentStatus(
    id: string,
    statusOrPatch: IncidentStatus | UpdateIncidentStatusInput
  ): Promise<Incident | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return null;
    }
    const patch: UpdateIncidentStatusInput =
      typeof statusOrPatch === 'string' ? { status: statusOrPatch } : statusOrPatch;
    const doc = await IncidentModel.findByIdAndUpdate(
      id,
      { $set: patch },
      { new: true }
    ).lean();
    return doc ? toIncidentDTO(doc) : null;
  }

  async saveIncidentAnalysis(id: string, analysis: IncidentAnalysis): Promise<Incident | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return null;
    }
    const doc = await IncidentModel.findByIdAndUpdate(
      id,
      { $set: { analysis } },
      { new: true }
    ).lean();
    return doc ? toIncidentDTO(doc) : null;
  }

  async createRecoveryRecord(record: CreateRecoveryRecordInput): Promise<void> {
    await SimulatedRecoveryRecordModel.create({
      incidentId: new mongoose.Types.ObjectId(record.incidentId),
      service: record.service,
      actionId: record.actionId,
      status: record.status,
      message: record.message,
      verified: record.verified,
      approvedAt: new Date(),
    });
  }

  async listRecoveryRecords(limit = 50): Promise<SimulatedRecoveryAudit[]> {
    const docs = await SimulatedRecoveryRecordModel.find()
      .sort({ approvedAt: -1 })
      .limit(limit)
      .lean();
    return docs.map((doc) => ({
      incidentId: String(doc.incidentId),
      service: doc.service,
      actionId: doc.actionId,
      status: doc.status,
      message: doc.message,
      verified: Boolean(doc.verified),
      approvedAt:
        doc.approvedAt instanceof Date
          ? doc.approvedAt.toISOString()
          : new Date(doc.approvedAt).toISOString(),
    }));
  }
}

export const mongoSentinelStore = new MongoSentinelStore();
