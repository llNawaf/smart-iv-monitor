/** Builds backend /api/state payloads in the documented shape (see backend/ivmon/state.py). */
export function makeBed(bedId, over = {}) {
  const now = new Date().toISOString();
  return {
    bedId, dataMode: bedId === 1 ? 'LIVE' : 'SIMULATION', timestamp: now,
    primaryStatus: 'NORMAL', activeAlerts: [],
    weightGrams: 430.1, weightDataValid: true, weightStatus: 'OK', weightMessage: 'Weight sensor OK.',
    weightSensorConnected: true, weightDataFresh: true, weightLastUpdated: now,
    calibrationState: 'VERIFIED', calibrationChangedAt: null,
    remainingFluidMl: 400, remainingPercentage: 80, volumeStatus: 'OK', volumeMessage: null,
    fluid: { emptyBagWeightG: 30, initialVolumeMl: 500, fluidDensityGPerMl: 1, lowFluidThresholdPercent: 20, fluidName: 'Water' },
    flowStatus: 'FLOWING', lastReportedFlowStatus: 'FLOWING', monitoringStarted: true, firstDropDetected: true,
    totalDrops: 29, sessionDrops: 29, cumulativeDrops: 29, sessionId: 1, sessionStartedAt: null, awaitingFirstDrop: false, deviceFlowStatus: 'FLOWING', deviceDropCount: 29, dripRate: 60, dripRateAverage: 59.5, dripRateValid: true,
    stoppedSince: null, stoppedDurationSeconds: 0, stopTimerRestartedAfterGap: false,
    lastDropAt: now, secondsSinceLastDrop: 0.5, firmwareStopTimeoutSeconds: 10, possibleCauses: null,
    dripSensorConnected: true, dripDataFresh: true, dripStatus: 'OK', dripMessage: 'Drip sensor OK.', dripLastUpdated: now,
    devices: {
      esp32: { port: '/dev/cu.usbserial-0001', portOpen: true, error: null, lastLineAt: now, restarts: 0, lines: 10, malformedLines: 0, lastRawLine: 'Weight: 430.10 g' },
      arduino: { port: '/dev/cu.usbmodem1301', portOpen: true, error: null, lastLineAt: now, restarts: 0, sessionRestarts: 0, lines: 10, malformedLines: 0, lastRawLine: 'Drops: 29 | Rate: 60.0 drops/min | Status: FLOWING' },
    },
    simulation: bedId === 1 ? null : { scenario: 'normal', speed: 1 },
    ...over,
  };
}

export const stoppedOver = () => ({
  primaryStatus: 'FLOW_STOPPED', flowStatus: 'FLOW STOPPED', lastReportedFlowStatus: 'FLOW STOPPED', dripRate: 0,
  stoppedSince: new Date(Date.now() - 65_000).toISOString(), stoppedDurationSeconds: 65,
  activeAlerts: [
    { code: 'FLOW_STOPPED', status: 'FLOW_STOPPED', severity: 'critical', title: 'Flow stopped', message: 'No drop.', since: null },
    { code: 'LOW_FLUID', status: 'LOW_FLUID', severity: 'warning', title: 'Low fluid', message: 'Low.', since: null },
  ],
  possibleCauses: [{ code: 'BAG_EMPTY', text: 'The IV bag may be empty.' }],
});

export function snapshot(beds) {
  return { apiVersion: 1, mode: 'LIVE', serverTime: new Date().toISOString(), beds, simulationScenarios: {} };
}
