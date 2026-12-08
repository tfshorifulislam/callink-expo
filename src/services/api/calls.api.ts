import type { ActiveGroupCallSummary, CallRecord } from '@/types/calls';
import { apiRequest } from './client';

type DataResponse<T> = {
  success: boolean;
  data: T;
};

export async function getActiveCall(): Promise<CallRecord | null> {
  const response = await apiRequest<DataResponse<CallRecord | null>>(
    '/calls/active',
    { method: 'GET' }
  );
  return response.data;
}

export async function getActiveGroupCalls(): Promise<ActiveGroupCallSummary[]> {
  const response = await apiRequest<DataResponse<ActiveGroupCallSummary[]>>(
    '/calls/group/active',
    { method: 'GET' }
  );
  return response.data ?? [];
}
