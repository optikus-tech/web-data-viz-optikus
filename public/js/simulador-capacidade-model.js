(function (root) {
  const requiredConfigFields = [
    "cpu_cores_total",
    "cpu_cores_por_camera",
    "cpu_cores_por_operador",
    "ram_total_gb",
    "ram_gb_por_camera",
    "ram_gb_por_operador",
    "armazenamento_total_tb",
    "bitrate_mbps_por_camera",
    "retencao_dias",
    "rede_rx_mbps",
    "rede_tx_mbps",
    "percentual_operadores_ativos",
    "streams_por_operador",
    "overhead_rede_pct",
    "margem_seguranca_pct",
    "fonte_benchmark"
  ];

  function getMissingConfiguration(config) {
    if (!config) return requiredConfigFields.slice();
    return requiredConfigFields.filter((field) => (
      config[field] === null || config[field] === undefined || config[field] === ""
    ));
  }

  function asNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function ratio(value, capacity) {
    return capacity > 0 ? value / capacity * 100 : null;
  }

  function floorCapacity(value) {
    const nearestInteger = Math.round(value);
    const tolerance = Number.EPSILON * Math.max(1, Math.abs(value)) * 16;
    return Math.floor(Math.abs(value - nearestInteger) <= tolerance ? nearestInteger : value);
  }

  function aggregateEquipmentCapacity(input) {
    const equipmentCount = asNumber(input.equipmentCount);
    const projectedCamerasPerEquipment = asNumber(input.projectedCamerasPerEquipment);
    const projectedOperatorsPerEquipment = asNumber(input.projectedOperatorsPerEquipment);
    const resourceCameraCapacity = asNumber(input.resourceCameraCapacity);
    const channelCapacity = asNumber(input.channelsPerEquipment);
    const operatorCapacity = asNumber(input.operatorCapacityPerEquipment);

    if (!Number.isInteger(equipmentCount) || equipmentCount < 1
      || projectedCamerasPerEquipment === null || projectedCamerasPerEquipment < 0
      || projectedOperatorsPerEquipment === null || projectedOperatorsPerEquipment < 0) {
      return { missing: ["quantidade de equipamentos e cargas projetadas válidas"] };
    }

    const cameraLimits = [resourceCameraCapacity, channelCapacity]
      .filter((value) => value !== null && value >= 0);
    const cameraCapacityPerEquipment = cameraLimits.length
      ? Math.min(...cameraLimits)
      : null;
    const projectedCameras = projectedCamerasPerEquipment * equipmentCount;
    const projectedOperators = projectedOperatorsPerEquipment * equipmentCount;
    const totalCameraCapacity = cameraCapacityPerEquipment === null
      ? null
      : cameraCapacityPerEquipment * equipmentCount;
    const equipmentRequiredForCameras = cameraCapacityPerEquipment === null
      ? null
      : projectedCameras === 0
        ? 0
        : cameraCapacityPerEquipment > 0
          ? Math.ceil(projectedCameras / cameraCapacityPerEquipment)
          : null;
    const equipmentRequiredForOperators = operatorCapacity === null
      ? null
      : projectedOperators === 0
        ? 0
        : operatorCapacity > 0
          ? Math.ceil(projectedOperators / operatorCapacity)
          : null;
    const requirements = [
      equipmentRequiredForCameras,
      equipmentRequiredForOperators
    ].filter((value) => value !== null);

    return {
      missing: [],
      equipmentCount,
      projectedCameras,
      projectedOperators,
      cameraCapacityPerEquipment,
      totalCameraCapacity,
      remainingCameraCapacity: totalCameraCapacity === null
        ? null
        : Math.max(0, totalCameraCapacity - projectedCameras),
      equipmentRequired: requirements.length ? Math.max(...requirements) : null,
      equipmentRequiredForCameras,
      equipmentRequiredForOperators
    };
  }

  function positiveDifference(required, available) {
    const difference = required - available;
    const tolerance = Number.EPSILON * Math.max(1, Math.abs(required)) * 16;
    return difference > tolerance ? difference : 0;
  }

  function capacityInCameras(baseCameras, remaining, perCamera) {
    if (perCamera <= 0) return null;
    return Math.max(0, floorCapacity(baseCameras + remaining / perCamera));
  }

  function capacityInOperators(baseOperators, remainingActive, perActiveOperator, activeRatio) {
    if (perActiveOperator <= 0 || activeRatio <= 0) return null;
    return Math.max(0, floorCapacity(
      baseOperators + remainingActive / perActiveOperator / activeRatio
    ));
  }

  function calculate(input) {
    const config = input.config;
    const missing = getMissingConfiguration(config);
    if (missing.length) return { missing };

    const baselineCameras = asNumber(input.baselineCameras);
    const projectedCameras = asNumber(input.projectedCameras);
    const baselineOperators = asNumber(input.baselineOperators);
    const projectedOperators = asNumber(input.projectedOperators);
    const currentCpu = asNumber(input.currentMetrics.CPU);
    const currentMemory = asNumber(input.currentMetrics.Memoria);
    const currentDisk = asNumber(input.currentMetrics.Disco);
    const cpuLimits = input.limits.CPU;
    const memoryLimits = input.limits.Memoria;
    const diskLimits = input.limits.Disco;

    if ([baselineCameras, projectedCameras, baselineOperators, projectedOperators,
      currentCpu, currentMemory, currentDisk].some((value) => value === null)) {
      return { missing: ["capturas e quantidades de linha de base válidas"] };
    }

    const activeRatio = Number(config.percentual_operadores_ativos) / 100;
    const baselineActiveOperators = baselineOperators * activeRatio;
    const projectedActiveOperators = projectedOperators * activeRatio;
    const deltaCameras = projectedCameras - baselineCameras;
    const deltaActiveOperators = projectedActiveOperators - baselineActiveOperators;
    const safetyMargin = Number(config.margem_seguranca_pct) / 100;
    const networkOverhead = 1 + Number(config.overhead_rede_pct) / 100;

    const cpuTotalCores = Number(config.cpu_cores_total);
    const currentCpuCores = currentCpu / 100 * cpuTotalCores;
    const projectedCpuCores = Math.max(0, currentCpuCores
      + deltaCameras * Number(config.cpu_cores_por_camera)
      + deltaActiveOperators * Number(config.cpu_cores_por_operador));
    const cpuProjected = ratio(projectedCpuCores, cpuTotalCores);
    const operationalLimit = (1 - safetyMargin) * 100;
    const cpuTargetRatio = Math.min(cpuLimits[0], operationalLimit) / 100;
    const cpuTargetCores = cpuTotalCores * cpuTargetRatio;

    const memoryTotalGb = Number(config.ram_total_gb);
    const currentMemoryGb = currentMemory / 100 * memoryTotalGb;
    const projectedMemoryGb = Math.max(0, currentMemoryGb
      + deltaCameras * Number(config.ram_gb_por_camera)
      + deltaActiveOperators * Number(config.ram_gb_por_operador));
    const memoryProjected = ratio(projectedMemoryGb, memoryTotalGb);
    const memoryTargetRatio = Math.min(memoryLimits[0], operationalLimit) / 100;
    const memoryTargetGb = memoryTotalGb * memoryTargetRatio;

    const storageTotalTb = Number(config.armazenamento_total_tb);
    const currentUsedStorageTb = storageTotalTb * currentDisk / 100;
    const footagePerCameraTb = Number(config.bitrate_mbps_por_camera)
      * 10.8
      * Number(config.retencao_dias)
      / 1000;
    const baselineFootageTb = baselineCameras * footagePerCameraTb;
    const otherUsedStorageTb = Math.max(0, currentUsedStorageTb - baselineFootageTb);
    const projectedStorageTb = otherUsedStorageTb + projectedCameras * footagePerCameraTb;
    const storageProjected = ratio(projectedStorageTb, storageTotalTb);
    const usableStorageAtAlertTb = storageTotalTb
      * Math.min(diskLimits[0] / 100, 1 - safetyMargin);
    const storageTargetRatio = usableStorageAtAlertTb / storageTotalTb;

    const inboundPerCameraMbps = Number(config.bitrate_mbps_por_camera) * networkOverhead;
    const projectedRxMbps = projectedCameras * inboundPerCameraMbps;
    const projectedTxMbps = projectedActiveOperators
      * Number(config.streams_por_operador)
      * Number(config.bitrate_mbps_por_camera)
      * networkOverhead;
    const networkRxProjected = ratio(projectedRxMbps, Number(config.rede_rx_mbps));
    const networkTxProjected = ratio(projectedTxMbps, Number(config.rede_tx_mbps));
    const networkProjected = Math.max(networkRxProjected || 0, networkTxProjected || 0);
    const networkLimit = operationalLimit;
    const networkTargetRatio = 1 - safetyMargin;

    const cpuOperatorDelta = deltaActiveOperators * Number(config.cpu_cores_por_operador);
    const memoryOperatorDelta = deltaActiveOperators * Number(config.ram_gb_por_operador);
    const capacityByMetric = [
      {
        key: "CPU",
        label: "CPU",
        cameras: capacityInCameras(
          baselineCameras,
          cpuTargetCores - currentCpuCores - cpuOperatorDelta,
          Number(config.cpu_cores_por_camera)
        )
      },
      {
        key: "Memoria",
        label: "RAM",
        cameras: capacityInCameras(
          baselineCameras,
          memoryTargetGb - currentMemoryGb - memoryOperatorDelta,
          Number(config.ram_gb_por_camera)
        )
      },
      {
        key: "Disco",
        label: "Armazenamento",
        cameras: footagePerCameraTb > 0
          ? floorCapacity(Math.max(0, usableStorageAtAlertTb - otherUsedStorageTb) / footagePerCameraTb)
          : null
      },
      {
        key: "Rede RX",
        label: "Rede de entrada",
        cameras: inboundPerCameraMbps > 0
          ? Math.max(0, floorCapacity(
            Number(config.rede_rx_mbps) * (1 - safetyMargin) / inboundPerCameraMbps
          ))
          : null
      }
    ];

    const gpuUsage = asNumber(config.gpu_uso_atual_pct);
    const gpuTotalTflops = asNumber(config.gpu_total_tflops);
    const gpuTflopsPerCamera = asNumber(config.gpu_tflops_por_camera);
    const gpuConfigured = gpuUsage !== null
      && gpuTotalTflops !== null
      && gpuTflopsPerCamera !== null
      && gpuTotalTflops > 0;
    let gpuProjected = null;
    let projectedGpuTflops = null;
    if (gpuConfigured) {
      const currentGpuTflops = gpuUsage
        / 100
        * gpuTotalTflops;
      projectedGpuTflops = Math.max(0, currentGpuTflops
        + deltaCameras * gpuTflopsPerCamera
        + deltaActiveOperators * Number(config.gpu_tflops_por_operador || 0));
      gpuProjected = ratio(projectedGpuTflops, gpuTotalTflops);
      const gpuTargetTflops = gpuTotalTflops * (1 - safetyMargin);
      capacityByMetric.push({
        key: "GPU",
        label: "GPU",
        cameras: capacityInCameras(
          baselineCameras,
          gpuTargetTflops - currentGpuTflops
            - deltaActiveOperators * Number(config.gpu_tflops_por_operador || 0),
          gpuTflopsPerCamera
        )
      });
    }

    const cameraCapacity = capacityByMetric
      .filter((item) => item.cameras !== null)
      .reduce((lowest, item) => item.cameras < lowest.cameras ? item : lowest);
    const usableTxMbps = Number(config.rede_tx_mbps) * (1 - safetyMargin);
    const txPerActiveOperatorMbps = Number(config.streams_por_operador)
      * Number(config.bitrate_mbps_por_camera)
      * networkOverhead;
    const cpuOperatorCapacity = capacityInOperators(
      baselineOperators,
      cpuTargetCores - currentCpuCores - deltaCameras * Number(config.cpu_cores_por_camera),
      Number(config.cpu_cores_por_operador),
      activeRatio
    );
    const memoryOperatorCapacity = capacityInOperators(
      baselineOperators,
      memoryTargetGb - currentMemoryGb - deltaCameras * Number(config.ram_gb_por_camera),
      Number(config.ram_gb_por_operador),
      activeRatio
    );
    const networkOperatorCapacity = txPerActiveOperatorMbps > 0 && activeRatio > 0
      ? Math.max(0, floorCapacity(usableTxMbps / txPerActiveOperatorMbps / activeRatio))
      : null;
    const operatorCapacity = [cpuOperatorCapacity, memoryOperatorCapacity, networkOperatorCapacity]
      .filter((value) => value !== null)
      .reduce((lowest, value) => Math.min(lowest, value), Infinity);

    const expansionNeeds = [
      {
        key: "CPU",
        additional: positiveDifference(projectedCpuCores / cpuTargetRatio, cpuTotalCores),
        unit: "núcleos"
      },
      {
        key: "RAM",
        additional: positiveDifference(projectedMemoryGb / memoryTargetRatio, memoryTotalGb),
        unit: "GB"
      },
      {
        key: "Armazenamento",
        additional: positiveDifference(projectedStorageTb / storageTargetRatio, storageTotalTb),
        unit: "TB"
      },
      {
        key: "Rede RX",
        additional: positiveDifference(projectedRxMbps / networkTargetRatio, Number(config.rede_rx_mbps)),
        unit: "Mbps"
      },
      {
        key: "Rede TX",
        additional: positiveDifference(projectedTxMbps / networkTargetRatio, Number(config.rede_tx_mbps)),
        unit: "Mbps"
      }
    ];
    if (gpuConfigured) {
      expansionNeeds.push({
        key: "GPU",
        additional: positiveDifference(projectedGpuTflops / networkTargetRatio, gpuTotalTflops),
        unit: "TFLOPS"
      });
    }

    const metrics = [
      {
        key: "CPU",
        label: "CPU",
        current: currentCpu,
        projected: cpuProjected,
        alertLimit: cpuLimits[0],
        criticalLimit: cpuLimits[1],
        capacity: capacityByMetric.find((item) => item.key === "CPU").cameras,
        unit: "%"
      },
      {
        key: "Memoria",
        label: "Memória RAM",
        current: currentMemory,
        projected: memoryProjected,
        alertLimit: memoryLimits[0],
        criticalLimit: memoryLimits[1],
        capacity: capacityByMetric.find((item) => item.key === "Memoria").cameras,
        unit: "%"
      },
      {
        key: "Disco",
        label: "Armazenamento",
        current: currentDisk,
        projected: storageProjected,
        alertLimit: Math.min(diskLimits[0], networkLimit),
        criticalLimit: diskLimits[1],
        capacity: capacityByMetric.find((item) => item.key === "Disco").cameras,
        unit: "%",
        detail: `${projectedStorageTb.toFixed(2)} TB de ${storageTotalTb.toFixed(2)} TB`
      },
      {
        key: "Rede",
        label: "Rede",
        current: null,
        projected: networkProjected,
        alertLimit: networkLimit,
        criticalLimit: 100,
        capacity: capacityByMetric.find((item) => item.key === "Rede RX").cameras,
        unit: "%",
        detail: `RX ${projectedRxMbps.toFixed(0)} / ${Number(config.rede_rx_mbps).toFixed(0)} Mbps · TX ${projectedTxMbps.toFixed(0)} / ${Number(config.rede_tx_mbps).toFixed(0)} Mbps`
      }
    ];

    if (gpuConfigured) {
      metrics.push({
        key: "GPU",
        label: "GPU",
        current: gpuUsage,
        projected: gpuProjected,
        alertLimit: networkLimit,
        criticalLimit: 100,
        capacity: capacityByMetric.find((item) => item.key === "GPU").cameras,
        unit: "%"
      });
    }

    metrics.forEach((metric) => {
      metric.status = metric.projected >= metric.criticalLimit
        ? "critical"
        : metric.projected >= metric.alertLimit
          ? "attention"
          : "ok";
    });

    const worstMetric = metrics.reduce((worst, metric) => (
      metric.projected / metric.criticalLimit > worst.projected / worst.criticalLimit
        ? metric
        : worst
    ), metrics[0]);
    const serversRequired = projectedCameras === 0
      ? 0
      : cameraCapacity.cameras > 0
        ? Math.ceil(projectedCameras / cameraCapacity.cameras)
        : null;
    const serversRequiredForOperators = projectedOperators === 0
      ? 0
      : operatorCapacity > 0
        ? Math.ceil(projectedOperators / operatorCapacity)
        : null;
    const serversRequiredTotal = serversRequired === null || serversRequiredForOperators === null
      ? null
      : Math.max(serversRequired, serversRequiredForOperators);

    return {
      missing: [],
      metrics,
      baselineCameras,
      projectedCameras,
      baselineOperators,
      projectedOperators,
      projectedActiveOperators,
      cameraCapacity: cameraCapacity.cameras,
      bottleneck: cameraCapacity.label,
      serversRequired,
      serversRequiredForOperators,
      serversRequiredTotal,
      remainingCameras: Math.max(0, cameraCapacity.cameras - projectedCameras),
      operatorCapacity: Number.isFinite(operatorCapacity) ? operatorCapacity : null,
      storageDailyGbPerCamera: Number(config.bitrate_mbps_por_camera) * 10.8,
      storageProjectedTb: projectedStorageTb,
      expansionNeeds: expansionNeeds.filter((item) => item.additional > 0),
      worstMetric,
      overall: metrics.reduce((status, metric) => {
        const priority = { ok: 0, attention: 1, critical: 2 };
        return priority[metric.status] > priority[status] ? metric.status : status;
      }, "ok")
    };
  }

  const api = { calculate, aggregateEquipmentCapacity, getMissingConfiguration };
  root.SimuladorCapacidade = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
