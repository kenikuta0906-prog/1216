import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderInput,
  FolderOutput,
  Globe,
  Image as ImageIcon,
  Info,
  Layers,
  Link2,
  Map as MapIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Route,
  Search,
  Sliders,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ImportSettings,
  JobPhoto,
  LINE_COLOR_PRESETS,
  LineStyleType,
  PointType,
  RawObservation,
  SurveyJob,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {PhotoEditorModal} from './PhotoEditorModal';
import {planeRectToLatLon} from '../utils/japanGeo';
import {
  exportCrossSectionsToCSV,
  exportCrossSectionsToSIMA,
  exportObservationsToCSV,
  exportToAPA,
  exportToCSV,
  exportToSIMA,
  getApaObservationCount,
  parseAPAFull,
  parseCSV,
  parseSIMAFull,
  readSurveyTextFile,
  triggerFileDownload,
} from '../utils/simaExchange';
import {calcAzimuthAndDist, calcPolygonArea, formatDMS} from '../utils/surveyMath';
import {
  buildStationGroups,
  formatStationChipLabel,
  getCombinedPointIdsForStationGroups,
  RetroactiveStationEditParams,
} from '../utils/stationGroups';
import {StationRetroactiveEditModal} from './StationRetroactiveEditModal';
import {matchPointPrefixStrict} from '../utils/pointVisibility';
import {fmtArea, fmtCoord, fmtDist, fmtHeight} from '../utils/rounding';

interface PointsManagerPanelProps {
  job: SurveyJob;
  coordDecimals: 3 | 4;
  zone?: number;
  tempC?: number;
  pressureHpa?: number;
  importSettings?: ImportSettings;
  onUpdateImportSettings?: (patch: Partial<ImportSettings>) => void;
  onAddPoint: (pt: {
    name: string;
    x: number;
    y: number;
    z: number;
    code: string;
    type: PointType;
  }) => void;
  onUpdatePoint?: (
    id: string,
    patch: {name: string; x: number; y: number; z: number; code: string; type: PointType}
  ) => void;
  onDeletePoint: (id: string) => void;
  onBulkDeletePoints?: (ids: string[]) => void;
  onBulkChangePointType?: (ids: string[], type: PointType) => void;
  onDuplicatePoint?: (pt: SurveyPoint) => void;
  onDeleteObservation?: (obsId: string) => void;
  onUpdateObservation?: (obsId: string, patch: {targetName: string; code: string}) => void;
  onSetAsStation?: (pt: SurveyPoint) => void;
  onSetAsBacksight?: (pt: SurveyPoint) => void;
  onOpenStationSetup?: () => void;
  onOpenMap?: (pointId?: string) => void;
  onOpenExchange?: () => void;
  onOpenCamera?: () => void;
  onOpenCameraForPoint?: (pt: SurveyPoint) => void;
  onImportData?: (result: {
    points: SurveyPoint[];
    lines: SurveyLine[];
    observations?: RawObservation[];
    replaceExisting: boolean;
    source?: 'apa' | 'sima' | 'csv';
  }) => void;
  onRestoreJobBackup?: (job: SurveyJob) => void;
  onOpenSettingsGis?: () => void;
  onAddLine?: (line: Omit<SurveyLine, 'id'>) => void;
  onUpdateLine?: (lineId: string, patch: Partial<Omit<SurveyLine, 'id'>>) => void;
  onDeleteLine?: (lineId: string) => void;
  onDeleteRound?: (roundId: string) => void;
  onDeleteCrossSection?: (secId: string) => void;
  onDeleteInspection?: (inspId: string) => void;
  onDeleteTie?: (tieId: string) => void;
  onDeleteStructure?: (id: string) => void;
  onDeleteMemo?: (id: string) => void;
  onUpdatePhoto?: (photo: JobPhoto) => void;
  onDeletePhoto?: (photoId: string) => void;
  onEditStationGroup?: (params: RetroactiveStationEditParams) => void;
  hiddenPointIds?: string[];
  onUpdateHiddenPointIds?: (ids: string[]) => void;
  onOpenPointVisibility?: () => void;
  focusPointsSeq?: number;
}

const DEFAULT_IMPORT_SETTINGS: ImportSettings = {
  coordOrder: 'XY',
  skipHeader: false,
  scaleFactor: 1.0,
  defaultPointType: 'stakeout',
  replaceExisting: false,
};

type MainMode = 'manage' | 'export' | 'import';
type DataCategory = 'points' | 'lines' | 'obs' | 'cross' | 'insp' | 'cad' | 'photos';
type SortMode = 'order' | 'name' | 'z_asc' | 'type';

export const PointsManagerPanel: React.FC<PointsManagerPanelProps> = ({
  job,
  coordDecimals,
  zone,
  tempC = 20,
  pressureHpa = 1013.2,
  importSettings = DEFAULT_IMPORT_SETTINGS,
  onUpdateImportSettings,
  onAddPoint,
  onUpdatePoint,
  onDeletePoint,
  onBulkDeletePoints,
  onBulkChangePointType,
  onDuplicatePoint,
  onDeleteObservation,
  onUpdateObservation,
  onSetAsStation,
  onSetAsBacksight,
  onOpenMap,
  onOpenCamera,
  onOpenCameraForPoint,
  onImportData,
  onRestoreJobBackup,
  onOpenSettingsGis,
  onAddLine,
  onUpdateLine,
  onDeleteLine,
  onDeleteRound,
  onDeleteCrossSection,
  onDeleteInspection,
  onDeleteTie,
  onDeleteStructure,
  onDeleteMemo,
  onUpdatePhoto,
  onDeletePhoto,
  onEditStationGroup,
  hiddenPointIds = [],
  onUpdateHiddenPointIds,
  onOpenPointVisibility,
  focusPointsSeq,
}) => {
  const activeZone = zone ?? job.zone ?? 2;
  const [mainMode, setMainMode] = useState<MainMode>('manage');
  const [category, setCategory] = useState<DataCategory>('points');
  const [obsSubMode, setObsSubMode] = useState<'single' | 'rounds' | 'resection'>('single');

  useEffect(() => {
    if (!focusPointsSeq) return;
    setMainMode('manage');
    setCategory('points');
    setVisibilityFilter('visible');
  }, [focusPointsSeq]);

  // Coordinates filtering, sorting, selection & minimize toggles
  const [showPointTools, setShowPointTools] = useState(false);
  const [expandedPointId, setExpandedPointId] = useState<string | null>(null);
  const [showObsTools, setShowObsTools] = useState(false);
  const [collapsedObsStationKeys, setCollapsedObsStationKeys] = useState<string[]>([]);
  const [showExportCombine, setShowExportCombine] = useState(false);
  const [showExportOptions, setShowExportOptions] = useState(false);
  const [filterType, setFilterType] = useState<'all' | PointType>('all');
  const [visibilityFilter, setVisibilityFilter] = useState<'visible' | 'hidden' | 'all'>('visible');
  const [prefixFilter, setPrefixFilter] = useState<string>('');
  const [stationFilterKey, setStationFilterKey] = useState<string>('all');
  const [excludedStationKeys, setExcludedStationKeys] = useState<string[]>([]);
  const [obsGroupByStation, setObsGroupByStation] = useState<boolean>(true);
  const [searchText, setSearchText] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('order');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchTypeTarget, setBatchTypeTarget] = useState<PointType>('control');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  // Add / Edit / Detail Point state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newX, setNewX] = useState('');
  const [newY, setNewY] = useState('');
  const [newZ, setNewZ] = useState('0.000');
  const [newCode, setNewCode] = useState('境界');
  const [newType, setNewType] = useState<PointType>('stakeout');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editX, setEditX] = useState('');
  const [editY, setEditY] = useState('');
  const [editZ, setEditZ] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editType, setEditType] = useState<PointType>('stakeout');

  const [detailPoint, setDetailPoint] = useState<SurveyPoint | null>(null);

  // Line / Route creation & 測点確認 modal
  const [showAddLine, setShowAddLine] = useState(false);
  const [newLineName, setNewLineName] = useState('');
  const [newLineStyle, setNewLineStyle] = useState<LineStyleType>('boundary');
  const [newLineColor, setNewLineColor] = useState<string | null>(null);
  const [newLinePtIds, setNewLinePtIds] = useState<string[]>([]);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [editLineName, setEditLineName] = useState('');
  const [editLineStyle, setEditLineStyle] = useState<LineStyleType>('boundary');
  const [editLineColor, setEditLineColor] = useState<string | null>(null);
  const [inspectLine, setInspectLine] = useState<SurveyLine | null>(null);

  // Observation editing / Round / CrossSection expansion
  const [editingObsId, setEditingObsId] = useState<string | null>(null);
  const [editObsName, setEditObsName] = useState('');
  const [editObsCode, setEditObsCode] = useState('');
  const [expandedRoundId, setExpandedRoundId] = useState<string | null>(null);
  const [editingStationGroupKey, setEditingStationGroupKey] = useState<string | null>(null);
  const [expandedCrossId, setExpandedCrossId] = useState<string | null>(null);

  // Photo preview & editor state
  const [previewPhoto, setPreviewPhoto] = useState<JobPhoto | null>(null);
  const [previewZoomStep, setPreviewZoomStep] = useState<0 | 1 | 2 | 3>(0);
  const [editingPhoto, setEditingPhoto] = useState<JobPhoto | null>(null);

  // Notice banner
  const [notice, setNotice] = useState<{text: string; kind?: 'ok' | 'warn'; showMapLink?: boolean} | null>(
    null
  );

  useEffect(() => {
    const handleBack = (e: Event) => {
      if (editingPhoto) {
        e.preventDefault();
        setEditingPhoto(null);
      } else if (previewPhoto) {
        e.preventDefault();
        setPreviewPhoto(null);
      } else if (detailPoint) {
        e.preventDefault();
        setDetailPoint(null);
      } else if (inspectLine) {
        e.preventDefault();
        setInspectLine(null);
      } else if (showAddLine) {
        e.preventDefault();
        setShowAddLine(false);
      } else if (showAddForm) {
        e.preventDefault();
        setShowAddForm(false);
      } else if (editingId) {
        e.preventDefault();
        setEditingId(null);
      } else if (mainMode !== 'manage') {
        e.preventDefault();
        setMainMode('manage');
      }
    };
    window.addEventListener('s5-android-back', handleBack);
    return () => window.removeEventListener('s5-android-back', handleBack);
  }, [
    editingPhoto,
    previewPhoto,
    detailPoint,
    inspectLine,
    showAddLine,
    showAddForm,
    editingId,
    mainMode,
  ]);

  // File Export state (FIELD-POCKET p.242+ ファイル出力)
  const [simaDatum, setSimaDatum] = useState<'省略' | '測地成果2011' | '測地成果2024'>('測地成果2011');
  const [simaIncludeLines, setSimaIncludeLines] = useState(true);
  const [exportScope, setExportScope] = useState<'all' | 'visible' | 'selected'>('all');
  const [apaIncludeCoords, setApaIncludeCoords] = useState(true);
  const [apaIncludeObs, setApaIncludeObs] = useState(true);
  const [csvExportOrder, setCsvExportOrder] = useState<'XY' | 'YX'>('XY');
  const [exportPreview, setExportPreview] = useState<{
    filename: string;
    content: string;
    mime: string;
    lineCount: number;
  } | null>(null);
  const [copiedPreview, setCopiedPreview] = useState(false);

  // File Import state (FIELD-POCKET p.242+ ファイル入力)
  const [importKind, setImportKind] = useState<'sima' | 'apa' | 'csv'>('sima');
  const [showImportCfgModal, setShowImportCfgModal] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const rounds = job.rounds ?? [];
  const crossSections = job.crossSections ?? [];
  const structures = job.structures ?? [];
  const memos = job.memos ?? [];
  const resectionObs = job.station.resectionObs ?? [];

  const showNotice = (text: string, kind: 'ok' | 'warn' = 'ok', showMapLink = false) => {
    setNotice({text, kind, showMapLink});
  };

  const typeLabel = (t: PointType) => {
    switch (t) {
      case 'station':
        return '器械点';
      case 'backsight':
        return '後視点';
      case 'control':
        return '基準点';
      case 'stakeout':
        return '測設点';
      case 'measured':
        return '観測点';
    }
  };

  const lineStyleLabel = (s: LineStyleType) => {
    switch (s) {
      case 'boundary':
        return '境界';
      case 'road':
        return '道路端';
      case 'center':
        return '中心線';
      case 'structure':
        return '構造物';
    }
  };

  const pointById = useMemo(() => new Map(job.points.map((p) => [p.id, p])), [job.points]);

  const hiddenIdSet = useMemo(() => new Set(hiddenPointIds), [hiddenPointIds]);
  const visiblePointList = useMemo(
    () => job.points.filter((p) => !hiddenIdSet.has(p.id)),
    [job.points, hiddenIdSet]
  );
  const hiddenCount = job.points.length - visiblePointList.length;

  const togglePointVisibility = (pointId: string) => {
    if (!onUpdateHiddenPointIds) return;
    const next = new Set(hiddenIdSet);
    if (next.has(pointId)) {
      next.delete(pointId);
    } else {
      next.add(pointId);
    }
    onUpdateHiddenPointIds(Array.from(next));
  };

  const setBatchVisibility = (ids: string[], visible: boolean) => {
    if (!onUpdateHiddenPointIds || ids.length === 0) return;
    const next = new Set(hiddenIdSet);
    for (const id of ids) {
      if (visible) next.delete(id);
      else next.add(id);
    }
    onUpdateHiddenPointIds(Array.from(next));
    showNotice(
      `${ids.length}点を図面・一覧で「${visible ? '表示' : '非表示'}」に変更しました`
    );
  };

  const validSelectedIds = useMemo(
    () => selectedIds.filter((id) => pointById.has(id)),
    [selectedIds, pointById]
  );

  const stationGroups = useMemo(
    () =>
      buildStationGroups({
        station: job.station,
        stationHistory: job.stationHistory,
        observations: job.observations,
        rounds,
        crossSections,
        points: job.points,
      }),
    [job.station, job.stationHistory, job.observations, rounds, crossSections, job.points]
  );

  const pointStationGroups = useMemo(
    () => stationGroups.filter((g) => g.points.length > 0),
    [stationGroups]
  );

  const obsStationGroups = useMemo(
    () => stationGroups.filter((g) => g.observations.length + g.rounds.length > 0),
    [stationGroups]
  );

  const pointTypeCounts = useMemo(() => {
    const counts: Record<PointType, number> = {
      control: 0,
      station: 0,
      backsight: 0,
      stakeout: 0,
      measured: 0,
    };
    for (const p of job.points) {
      counts[p.type] = (counts[p.type] ?? 0) + 1;
    }
    return counts;
  }, [job.points]);

  const effectiveFilterType: 'all' | PointType =
    filterType !== 'all' && (pointTypeCounts[filterType] ?? 0) === 0 ? 'all' : filterType;

  const effectiveVisibilityFilter: 'visible' | 'hidden' | 'all' =
    hiddenCount === 0 ? 'visible' : visibilityFilter;

  const visibleCategoryTabs = useMemo(() => {
    const linesCount = job.lines.length + (job.alignmentRoute ? 1 : 0);
    const obsTotalCount = job.observations.length + rounds.length + resectionObs.length;
    const inspTotalCount = job.inspections.length + job.tieHistory.length;
    const cadTotalCount = structures.length + memos.length;
    const tabs: Array<{id: DataCategory; label: string}> = [
      {
        id: 'points',
        label:
          hiddenCount > 0
            ? `座標 (${visiblePointList.length}/${job.points.length})`
            : job.points.length > 0
            ? `座標 (${job.points.length})`
            : '座標',
      },
    ];
    if (linesCount > 0) tabs.push({id: 'lines', label: `路線・画地 (${linesCount})`});
    if (obsTotalCount > 0) tabs.push({id: 'obs', label: `観測野帳 (${obsTotalCount})`});
    if (crossSections.length > 0) tabs.push({id: 'cross', label: `縦横断 (${crossSections.length})`});
    if (inspTotalCount > 0) tabs.push({id: 'insp', label: `検測・辺長 (${inspTotalCount})`});
    if (cadTotalCount > 0) tabs.push({id: 'cad', label: `図面・構造物 (${cadTotalCount})`});
    if (job.photos.length > 0) tabs.push({id: 'photos', label: `写真 (${job.photos.length})`});
    return tabs;
  }, [
    hiddenCount,
    visiblePointList.length,
    job.points.length,
    job.lines.length,
    job.alignmentRoute,
    job.observations.length,
    rounds.length,
    resectionObs.length,
    crossSections.length,
    job.inspections.length,
    job.tieHistory.length,
    structures.length,
    memos.length,
    job.photos.length,
  ]);

  const effectiveCategory: DataCategory = visibleCategoryTabs.some((t) => t.id === category)
    ? category
    : 'points';

  const visibleObsSubModes = useMemo(() => {
    const modes: Array<{id: 'single' | 'rounds' | 'resection'; label: string}> = [];
    if (job.observations.length > 0) {
      modes.push({id: 'single', label: `単回/放射 (${job.observations.length})`});
    }
    if (rounds.length > 0) {
      modes.push({id: 'rounds', label: `対回野帳 (${rounds.length})`});
    }
    if (resectionObs.length > 0) {
      modes.push({id: 'resection', label: `後方交会 (${resectionObs.length})`});
    }
    return modes;
  }, [job.observations.length, rounds.length, resectionObs.length]);

  const effectiveObsSubMode: 'single' | 'rounds' | 'resection' = visibleObsSubModes.some(
    (m) => m.id === obsSubMode
  )
    ? obsSubMode
    : visibleObsSubModes[0]?.id ?? 'single';

  const combinedStationKeys = useMemo(
    () =>
      obsStationGroups
        .filter((g) => !excludedStationKeys.includes(g.key))
        .map((g) => g.key),
    [obsStationGroups, excludedStationKeys]
  );

  const isPartialStationCombine =
    obsStationGroups.length > 0 && combinedStationKeys.length < obsStationGroups.length;

  const combinedApaObsCount = useMemo(
    () =>
      getApaObservationCount(
        job,
        isPartialStationCombine ? combinedStationKeys : undefined
      ),
    [job, isPartialStationCombine, combinedStationKeys]
  );

  const toggleStationCombineKey = (key: string) => {
    setExcludedStationKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleObsStationCollapse = (key: string) => {
    setCollapsedObsStationKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const activeStationFilterKey = useMemo(() => {
    if (stationFilterKey === 'all') return 'all';
    return stationGroups.some((g) => g.key === stationFilterKey) ? stationFilterKey : 'all';
  }, [stationFilterKey, stationGroups]);

  const activeStationPointIds = useMemo(() => {
    if (activeStationFilterKey === 'all') return null;
    const grp = stationGroups.find((g) => g.key === activeStationFilterKey);
    return new Set(grp?.points.map((p) => p.id) ?? []);
  }, [activeStationFilterKey, stationGroups]);

  const activeFilterCount = useMemo(() => {
    let cnt = 0;
    if (sortMode !== 'order') cnt++;
    if (effectiveFilterType !== 'all') cnt++;
    if (activeStationFilterKey !== 'all') cnt++;
    if (prefixFilter.trim()) cnt++;
    if (effectiveVisibilityFilter !== 'visible') cnt++;
    return cnt;
  }, [
    sortMode,
    effectiveFilterType,
    activeStationFilterKey,
    prefixFilter,
    effectiveVisibilityFilter,
  ]);

  const filteredPoints = useMemo(() => {
    const base = job.points.filter((pt) => {
      if (effectiveVisibilityFilter === 'visible' && hiddenIdSet.has(pt.id)) return false;
      if (effectiveVisibilityFilter === 'hidden' && !hiddenIdSet.has(pt.id)) return false;
      if (effectiveFilterType !== 'all' && pt.type !== effectiveFilterType) return false;
      if (activeStationPointIds && !activeStationPointIds.has(pt.id)) return false;
      if (prefixFilter.trim() && !matchPointPrefixStrict(pt.name, prefixFilter)) return false;
      if (searchText.trim()) {
        const q = searchText.toLowerCase();
        return (
          pt.name.toLowerCase().includes(q) ||
          pt.code.toLowerCase().includes(q) ||
          (pt.note || '').toLowerCase().includes(q) ||
          (pt.stationName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
    if (sortMode === 'order') return base;
    const copy = [...base];
    if (sortMode === 'name') {
      copy.sort((a, b) => a.name.localeCompare(b.name, 'ja', {numeric: true}));
    } else if (sortMode === 'z_asc') {
      copy.sort((a, b) => a.z - b.z);
    } else if (sortMode === 'type') {
      copy.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'ja'));
    }
    return copy;
  }, [
    job.points,
    effectiveVisibilityFilter,
    hiddenIdSet,
    effectiveFilterType,
    activeStationPointIds,
    prefixFilter,
    searchText,
    sortMode,
  ]);

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSelectAllFiltered = () => {
    const fIds = filteredPoints.map((p) => p.id);
    const allChecked = fIds.length > 0 && fIds.every((id) => validSelectedIds.includes(id));
    if (allChecked) {
      setSelectedIds((prev) => prev.filter((id) => !fIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...validSelectedIds, ...fIds])));
    }
  };

  const handleCreatePoint = (e: React.FormEvent) => {
    e.preventDefault();
    const x = parseFloat(newX);
    const y = parseFloat(newY);
    const z = parseFloat(newZ) || 0;
    if (!newName.trim() || Number.isNaN(x) || Number.isNaN(y)) return;
    onAddPoint({
      name: newName.trim(),
      x,
      y,
      z,
      code: newCode.trim() || '手入力',
      type: newType,
    });
    showNotice(`座標点「${newName.trim()}」を登録しました`);
    setNewName('');
    setNewX('');
    setNewY('');
    setNewZ('0.000');
    setShowAddForm(false);
  };

  const handleDuplicate = (pt: SurveyPoint) => {
    if (onDuplicatePoint) {
      onDuplicatePoint(pt);
      showNotice(`${pt.name} を複写しました`);
      return;
    }
    onAddPoint({
      name: `${pt.name}_copy`,
      x: pt.x,
      y: pt.y,
      z: pt.z,
      code: pt.code,
      type: pt.type,
    });
    showNotice(`${pt.name}_copy を作成しました`);
  };

  const executeBulkDelete = () => {
    if (validSelectedIds.length === 0) return;
    const count = validSelectedIds.length;
    if (onBulkDeletePoints) {
      onBulkDeletePoints(validSelectedIds);
    } else {
      validSelectedIds.forEach((id) => onDeletePoint(id));
    }
    setSelectedIds([]);
    setConfirmBulkDelete(false);
    showNotice(`選択した ${count}点を削除しました`);
  };

  const executeBulkTypeChange = () => {
    if (validSelectedIds.length === 0) return;
    const count = validSelectedIds.length;
    if (onBulkChangePointType) {
      onBulkChangePointType(validSelectedIds, batchTypeTarget);
    } else if (onUpdatePoint) {
      validSelectedIds.forEach((id) => {
        const pt = pointById.get(id);
        if (pt) {
          onUpdatePoint(id, {
            name: pt.name,
            x: pt.x,
            y: pt.y,
            z: pt.z,
            code: pt.code,
            type: batchTypeTarget,
          });
        }
      });
    }
    showNotice(`${count}点の種別を「${typeLabel(batchTypeTarget)}」へ変更しました`);
  };

  const runExport = (
    filename: string,
    content: string,
    mime = 'text/plain;charset=utf-8',
    msg?: string
  ) => {
    triggerFileDownload(filename, content, mime);
    setCopiedPreview(false);
    setExportPreview({
      filename,
      content,
      mime,
      lineCount: content ? content.split(/\r?\n/).length : 0,
    });
    if (msg) showNotice(msg);
  };

  const exportSubsetSIMA = (ids?: string[]) => {
    const targetIds = ids && ids.length > 0 ? ids : undefined;
    const content = exportToSIMA(job, {
      datumLabel: simaDatum,
      pointIds: targetIds,
      includeLines: simaIncludeLines,
    });
    const suffix = targetIds ? `_sel${targetIds.length}` : '';
    const count = targetIds ? targetIds.length : job.points.length;
    runExport(
      `${job.name}${suffix}.sim`,
      content,
      'text/plain;charset=utf-8',
      `${job.name}${suffix}.sim を出力しました（座標 ${count}点）`
    );
  };

  const exportSubsetAPA = (ids?: string[], stationKeys?: string[]) => {
    const targetIds = ids && ids.length > 0 ? ids : undefined;
    const keys =
      stationKeys && stationKeys.length > 0
        ? stationKeys
        : isPartialStationCombine
        ? combinedStationKeys
        : undefined;
    const content = exportToAPA(job, {
      pointIds: targetIds,
      stationGroupKeys: keys,
      includeCoords: apaIncludeCoords,
      includeObservations: apaIncludeObs,
      tempC,
      pressureHpa,
    });
    const suffix = targetIds
      ? `_sel${targetIds.length}`
      : keys && keys.length < obsStationGroups.length
      ? `_st${keys.length}`
      : '';
    const ptCount = apaIncludeCoords ? (targetIds ? targetIds.length : job.points.length) : 0;
    const obsCount = apaIncludeObs ? getApaObservationCount(job, keys) : 0;
    runExport(
      `${job.name}${suffix}.apa`,
      content,
      'text/plain;charset=utf-8',
      `${job.name}${suffix}.apa を出力しました（座標G ${ptCount}件 / 観測F ${obsCount}件）`
    );
  };

  const exportCombinedByStations = (
    format: 'apa' | 'obs_csv' | 'sima',
    overrideKeys?: string[]
  ) => {
    const keys =
      overrideKeys && overrideKeys.length > 0 ? overrideKeys : combinedStationKeys;
    if (keys.length === 0) {
      showNotice('結合出力する器械点を1つ以上選択してください', 'warn');
      return;
    }
    const isAll = keys.length === obsStationGroups.length;
    const ptIds = isAll ? undefined : getCombinedPointIdsForStationGroups(job, keys);
    const stTag = isAll ? '_結合' : `_結合${keys.length}点`;
    if (format === 'apa') {
      const obsCnt = getApaObservationCount(job, keys);
      const ptCnt = ptIds ? ptIds.length : job.points.length;
      const content = exportToAPA(job, {
        pointIds: ptIds,
        stationGroupKeys: keys,
        includeCoords: true,
        includeObservations: true,
        tempC,
        pressureHpa,
      });
      runExport(
        `${job.name}${stTag}.apa`,
        content,
        'text/plain;charset=utf-8',
        `器械点結合APAを出力しました（${keys.length}器械点 · 座標 ${ptCnt}点 / 観測 ${obsCnt}件）`
      );
    } else if (format === 'obs_csv') {
      const obsCnt = getApaObservationCount(job, keys);
      const content = exportObservationsToCSV(job, {stationGroupKeys: keys});
      runExport(
        `${job.name}${stTag}_obs.csv`,
        content,
        'text/csv;charset=utf-8',
        `器械点結合観測CSVを出力しました（${keys.length}器械点 · ${obsCnt}件）`
      );
    } else {
      const ptCnt = ptIds ? ptIds.length : job.points.length;
      const content = exportToSIMA(job, {
        datumLabel: simaDatum,
        pointIds: ptIds,
        includeLines: simaIncludeLines,
      });
      runExport(
        `${job.name}${stTag}.sim`,
        content,
        'text/plain;charset=utf-8',
        `器械点結合SIMAを出力しました（${keys.length}器械点 · 座標 ${ptCnt}点）`
      );
    }
  };

  const exportSubsetCSV = (ids?: string[]) => {
    const targetIds = ids && ids.length > 0 ? ids : undefined;
    const content = exportToCSV(job, {pointIds: targetIds, coordOrder: csvExportOrder});
    const suffix = targetIds ? `_sel${targetIds.length}` : '';
    const count = targetIds ? targetIds.length : job.points.length;
    runExport(
      `${job.name}${suffix}.csv`,
      content,
      'text/csv;charset=utf-8',
      `${job.name}${suffix}.csv を出力しました（${count}点）`
    );
  };

  const triggerSurveyImport = (kind: 'sima' | 'apa' | 'csv') => {
    setImportKind(kind);
    if (fileInputRef.current) {
      fileInputRef.current.accept =
        kind === 'apa' ? '.apa,.txt' : kind === 'sima' ? '.sim,.sima,.txt' : '.csv,.txt';
      fileInputRef.current.click();
    }
  };

  const handleSurveyFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportData) return;
    const text = await readSurveyTextFile(file);
    let pts: SurveyPoint[] = [];
    let lns: SurveyLine[] = [];
    let obs: RawObservation[] = [];

    if (importKind === 'apa') {
      const res = parseAPAFull(text, importSettings);
      pts = res.points;
      obs = res.observations;
    } else if (importKind === 'sima') {
      const res = parseSIMAFull(text, importSettings);
      pts = res.points;
      lns = res.lines;
    } else {
      pts = parseCSV(text, importSettings);
    }

    if (pts.length > 0 || obs.length > 0) {
      onImportData({
        points: pts,
        lines: lns,
        observations: obs.length > 0 ? obs : undefined,
        replaceExisting: importSettings.replaceExisting,
        source: importKind,
      });
      if (importKind === 'sima' && pts.length > 0) {
        setMainMode('manage');
        setCategory('points');
      }
      const extra: string[] = [];
      if (lns.length > 0) extra.push(`区画・結線 ${lns.length}本`);
      else if (importKind === 'sima') extra.push('区画なし・点のみ');
      if (obs.length > 0) extra.push(`観測 ${obs.length}件`);
      const extraMsg = extra.length > 0 ? ` (${extra.join(' / ')})` : '';
      showNotice(
        `${file.name} (${importKind.toUpperCase()}) から ${pts.length}点${extraMsg}を取り込みました`,
        'ok',
        true
      );
    } else {
      showNotice('有効な座標・観測データが見つかりませんでした。取込設定を確認してください', 'warn');
    }
  };

  const handleBackupFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onRestoreJobBackup) return;
    try {
      const text = await readSurveyTextFile(file);
      const parsed = JSON.parse(text) as Partial<SurveyJob>;
      if (
        !parsed ||
        typeof parsed.name !== 'string' ||
        !Array.isArray(parsed.points) ||
        !parsed.station ||
        typeof parsed.station.stationX !== 'number'
      ) {
        showNotice('バックアップファイルの形式が正しくありません (.s5job.json)', 'warn');
        return;
      }
      const normalizedJob: SurveyJob = {
        id: parsed.id || `job_${Date.now()}`,
        name: parsed.name,
        zone: typeof parsed.zone === 'number' ? parsed.zone : 2,
        scaleFactor: typeof parsed.scaleFactor === 'number' ? parsed.scaleFactor : 1.0,
        createdAt: parsed.createdAt || new Date().toISOString(),
        station: parsed.station,
        points: parsed.points,
        lines: Array.isArray(parsed.lines) ? parsed.lines : [],
        observations: Array.isArray(parsed.observations) ? parsed.observations : [],
        traverseHistory: Array.isArray(parsed.traverseHistory) ? parsed.traverseHistory : [],
        tieHistory: Array.isArray(parsed.tieHistory) ? parsed.tieHistory : [],
        inspections: Array.isArray(parsed.inspections) ? parsed.inspections : [],
        photos: Array.isArray(parsed.photos) ? parsed.photos : [],
        mapOverlay: parsed.mapOverlay ?? null,
        memos: Array.isArray(parsed.memos) ? parsed.memos : [],
        structures: Array.isArray(parsed.structures) ? parsed.structures : [],
        rounds: Array.isArray(parsed.rounds) ? parsed.rounds : [],
        crossSections: Array.isArray(parsed.crossSections) ? parsed.crossSections : [],
        alignmentRoute: parsed.alignmentRoute ?? null,
        hiddenPointIds: Array.isArray(parsed.hiddenPointIds) ? parsed.hiddenPointIds : [],
      };
      onRestoreJobBackup(normalizedJob);
      showNotice(`現場「${normalizedJob.name}」を復元しました (${normalizedJob.points.length}点)`, 'ok', true);
    } catch {
      showNotice('JSONバックアップの読み込みに失敗しました', 'warn');
    }
  };

  // Route / Line 測点確認 calculation
  const inspectLineStats = useMemo(() => {
    if (!inspectLine) return null;
    const resolvedPts: SurveyPoint[] =
      inspectLine.pointIds.length >= 2
        ? inspectLine.pointIds
            .map((id) => pointById.get(id))
            .filter((p): p is SurveyPoint => !!p)
        : (inspectLine.coords ?? []).map((c, i) => ({
            id: `${inspectLine.id}_v_${i}`,
            name: `頂点${i + 1}`,
            x: c.x,
            y: c.y,
            z: 0,
            code: 'CAD作図',
            type: 'measured',
            createdAt: '',
          }));
    const pts = resolvedPts;
    let cumDist = 0;
    const rows = pts.map((pt, idx) => {
      let legDist = 0;
      let azRad: number | null = null;
      if (idx > 0) {
        const prev = pts[idx - 1];
        const res = calcAzimuthAndDist(prev.x, prev.y, prev.z, pt.x, pt.y, pt.z);
        legDist = res.hd;
        azRad = res.azimuthRad;
        cumDist += legDist;
      }
      return {pt, legDist, cumDist, azRad};
    });
    const area = pts.length >= 3 ? calcPolygonArea(pts) : null;
    return {pts, rows, totalLength: cumDist, area};
  }, [inspectLine, pointById]);

  const handleCreateLine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddLine || newLinePtIds.length < 2) return;
    const name = newLineName.trim() || `路線_${job.lines.length + 1}`;
    onAddLine({
      name,
      style: newLineStyle,
      color: newLineColor ?? undefined,
      pointIds: newLinePtIds,
    });
    setNewLineName('');
    setNewLineColor(null);
    setNewLinePtIds([]);
    setShowAddLine(false);
    showNotice(`結線「${name}」(${newLinePtIds.length}点) を登録しました`);
  };

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Hidden file pickers */}
      <input ref={fileInputRef} type="file" onChange={handleSurveyFileChange} className="hidden" />
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,.s5job.json"
        onChange={handleBackupFileChange}
        className="hidden"
      />

      {/* Compact Top Header */}
      <div className="bg-white border-b border-slate-200 px-3 py-1.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-extrabold text-slate-900 shrink-0">データ管理</span>
          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 font-mono truncate">
            {job.name} (第{activeZone}系)
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => onOpenPointVisibility?.()}
              className="text-[10px] px-2 py-1 rounded bg-amber-100 hover:bg-amber-200 border border-[#CA8A04] text-[#92400E] font-extrabold shrink-0 flex items-center gap-1"
            >
              <EyeOff className="w-3 h-3" />
              <span>除外 {hiddenCount}点</span>
            </button>
          )}
          {onOpenMap && (
            <button
              type="button"
              onClick={() => onOpenMap()}
              title="現在表示中の座標点を図面で確認"
              className="text-[10.5px] px-2 py-1 rounded bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold shrink-0 flex items-center gap-1"
            >
              <MapIcon className="w-3 h-3" />
              <span>図面で確認</span>
            </button>
          )}
        </div>
      </div>

      {/* Main FIELD-POCKET Data Management Mode Switcher */}
      <div className="bg-slate-200/80 border-b border-slate-300 px-2.5 py-1 grid grid-cols-3 gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setMainMode('manage')}
          className={`min-h-[34px] rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-colors ${
            mainMode === 'manage'
              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>データ管理</span>
        </button>
        <button
          type="button"
          onClick={() => setMainMode('export')}
          className={`min-h-[34px] rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-colors ${
            mainMode === 'export'
              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FolderOutput className="w-3.5 h-3.5" />
          <span>ファイル出力</span>
        </button>
        <button
          type="button"
          onClick={() => setMainMode('import')}
          className={`min-h-[34px] rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-colors ${
            mainMode === 'import'
              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FolderInput className="w-3.5 h-3.5" />
          <span>ファイル入力</span>
        </button>
      </div>

      {/* Content Body + Floating Notice Overlay */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {notice && (
          <div
            className={`absolute top-2 left-2.5 right-2.5 z-30 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-bold shadow-lg ${
              notice.kind === 'warn'
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-emerald-50 border-emerald-300 text-emerald-800'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {notice.kind === 'warn' ? (
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              )}
              <span className="break-words">{notice.text}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              {notice.showMapLink && onOpenPointVisibility && (
                <button
                  type="button"
                  onClick={onOpenPointVisibility}
                  className="min-h-[30px] px-2.5 rounded bg-white border border-[#CA8A04] text-[#92400E] text-[11px] font-extrabold flex items-center gap-1"
                >
                  <Eye className="w-3 h-3" />
                  <span>表示点を選択</span>
                </button>
              )}
              {notice.showMapLink && onOpenMap && (
                <button
                  type="button"
                  onClick={() => onOpenMap()}
                  className="min-h-[30px] px-2.5 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                >
                  <MapIcon className="w-3 h-3" />
                  <span>図面で確認</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="通知を閉じる"
                className="p-0.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* ==================== MODE 1: データ管理 ==================== */}
      {mainMode === 'manage' && (
        <>
          {/* Category Tabs (only non-zero categories; hidden if only 座標 exists) */}
          {visibleCategoryTabs.length > 1 && (
            <div className="bg-slate-100 border-b border-slate-200 px-2 py-1 flex items-center gap-1.5 overflow-x-auto shrink-0">
              {visibleCategoryTabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setCategory(t.id)}
                  className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-bold whitespace-nowrap border ${
                    effectiveCategory === t.id
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-2 space-y-2 text-xs">
            {/* ---------- 座標タブ ---------- */}
            {effectiveCategory === 'points' && (
              <>
                {/* Compact 1-Row Primary Toolbar */}
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      placeholder="点名・コード検索"
                      className="w-full h-8 pl-8 pr-6 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs placeholder:text-slate-400"
                    />
                    {searchText && (
                      <button
                        type="button"
                        onClick={() => setSearchText('')}
                        aria-label="検索をクリア"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAddForm((v) => !v)}
                    className={`h-8 px-2.5 rounded-lg border font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      showAddForm
                        ? 'bg-amber-200 border-[#CA8A04] text-slate-950'
                        : 'bg-[#FACC15] hover:bg-[#EAB308] border-[#CA8A04] text-slate-950'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>登録</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPointTools((v) => !v)}
                    aria-expanded={showPointTools}
                    className={`h-8 px-2.5 rounded-lg border font-bold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                      showPointTools || activeFilterCount > 0 || validSelectedIds.length > 0
                        ? 'bg-amber-50 border-[#CA8A04] text-[#92400E]'
                        : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>絞込</span>
                    {activeFilterCount > 0 && (
                      <span className="px-1 rounded bg-[#FACC15] text-slate-950 text-[10px] font-extrabold leading-tight">
                        {activeFilterCount}
                      </span>
                    )}
                    {showPointTools ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                {/* Collapsible / Minimizable Filter & Tools Drawer */}
                {showPointTools && (
                  <div className="bg-white rounded-lg border border-slate-300 p-2 space-y-2 shadow-2xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="flex items-center gap-1">
                        <ArrowUpDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <select
                          aria-label="並び順"
                          value={sortMode}
                          onChange={(e) => setSortMode(e.target.value as SortMode)}
                          className="h-8 px-2 rounded-lg border border-slate-300 bg-slate-50 text-slate-800 text-[11px] font-bold"
                        >
                          <option value="order">登録順</option>
                          <option value="name">点名順</option>
                          <option value="z_asc">標高Z昇順</option>
                          <option value="type">種別順</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={handleSelectAllFiltered}
                        className="h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-700 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                      >
                        <Check className="w-3.5 h-3.5 text-[#CA8A04]" />
                        <span>
                          {filteredPoints.length > 0 &&
                          filteredPoints.every((p) => validSelectedIds.includes(p.id))
                            ? '全解除'
                            : '表示を全選択'}
                        </span>
                      </button>
                      {onOpenPointVisibility && (
                        <button
                          type="button"
                          onClick={onOpenPointVisibility}
                          className={`h-8 px-2.5 rounded-lg border font-extrabold text-[11px] flex items-center gap-1 whitespace-nowrap ${
                            hiddenCount > 0
                              ? 'bg-amber-100 hover:bg-amber-200 border-[#CA8A04] text-[#92400E]'
                              : 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800'
                          }`}
                        >
                          {hiddenCount > 0 ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5 text-[#B45309]" />
                          )}
                          <span>表示点選択</span>
                        </button>
                      )}
                      {onOpenMap && (
                        <button
                          type="button"
                          onClick={() => onOpenMap()}
                          className="h-8 px-2.5 rounded-lg bg-[#FEF9C3] hover:bg-amber-200 border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap"
                        >
                          <MapIcon className="w-3.5 h-3.5 text-[#92400E]" />
                          <span>表示点を図面で確認</span>
                        </button>
                      )}
                    </div>

                    {/* Visibility Strip (only shown when hidden points exist) */}
                    {hiddenCount > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="flex items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg border border-slate-300">
                          {(
                            [
                              {id: 'visible', label: `表示中 (${visiblePointList.length})`},
                              {id: 'hidden', label: `非表示 (${hiddenCount})`},
                              {id: 'all', label: `すべて (${job.points.length})`},
                            ] as const
                          ).map((vf) => (
                            <button
                              key={vf.id}
                              type="button"
                              onClick={() => setVisibilityFilter(vf.id)}
                              className={`min-h-[26px] px-2 rounded-md border text-[10.5px] font-bold whitespace-nowrap ${
                                effectiveVisibilityFilter === vf.id
                                  ? 'bg-white text-slate-950 shadow-2xs border-slate-300'
                                  : 'border-transparent text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {vf.label}
                            </button>
                          ))}
                        </div>
                        {onUpdateHiddenPointIds && (
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateHiddenPointIds([]);
                              setVisibilityFilter('visible');
                              showNotice('すべての座標点を表示に戻しました');
                            }}
                            className="min-h-[26px] px-2 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[#92400E] text-[10.5px] font-extrabold whitespace-nowrap"
                          >
                            すべて表示に戻す
                          </button>
                        )}
                      </div>
                    )}

                    {/* Strict Prefix Filter */}
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10.5px] font-extrabold text-slate-600 shrink-0">
                        接頭辞:
                      </span>
                      <input
                        type="text"
                        value={prefixFilter}
                        onChange={(e) => setPrefixFilter(e.target.value)}
                        placeholder="例: G / GT (G≠GT)"
                        className="flex-1 min-w-0 h-8 px-2 rounded-lg border border-slate-300 bg-slate-50 font-mono text-[11px] font-bold text-slate-900 placeholder:text-slate-400"
                      />
                      {prefixFilter && (
                        <button
                          type="button"
                          onClick={() => setPrefixFilter('')}
                          aria-label="接頭辞絞込を解除"
                          className="h-8 px-1.5 rounded-lg border border-slate-300 bg-white text-slate-500 hover:text-slate-900"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Point Type Filter Chips (hide 0-count types; hide row if <2 types exist) */}
                    {(() => {
                      const activeTypes = (
                        [
                          {id: 'control', label: '基準点'},
                          {id: 'station', label: '器械点'},
                          {id: 'backsight', label: '後視点'},
                          {id: 'stakeout', label: '測設点'},
                          {id: 'measured', label: '観測点'},
                        ] as const
                      ).filter((f) => pointTypeCounts[f.id] > 0);
                      if (activeTypes.length < 2) return null;
                      return (
                        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                          <button
                            type="button"
                            onClick={() => setFilterType('all')}
                            className={`min-h-[28px] px-2 rounded-md text-[10.5px] font-bold whitespace-nowrap border ${
                              effectiveFilterType === 'all'
                                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            すべて
                          </button>
                          {activeTypes.map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setFilterType(f.id)}
                              className={`min-h-[28px] px-2 rounded-md text-[10.5px] font-bold whitespace-nowrap border ${
                                effectiveFilterType === f.id
                                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              {f.label} ({pointTypeCounts[f.id]})
                            </button>
                          ))}
                        </div>
                      );
                    })()}

                    {/* Station Filter Chips (only stations with >0 points) */}
                    {pointStationGroups.length > 0 && (
                      <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                        <span className="text-[10.5px] font-extrabold text-slate-600 shrink-0">
                          器械点別:
                        </span>
                        <button
                          type="button"
                          onClick={() => setStationFilterKey('all')}
                          className={`min-h-[26px] px-2 rounded-md text-[10.5px] font-bold whitespace-nowrap border ${
                            activeStationFilterKey === 'all'
                              ? 'bg-amber-100 border-[#CA8A04] text-slate-950'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          全器械点
                        </button>
                        {pointStationGroups.map((g) => (
                          <button
                            key={g.key}
                            type="button"
                            onClick={() => setStationFilterKey(g.key)}
                            className={`min-h-[26px] px-2 rounded-md text-[10.5px] font-bold whitespace-nowrap border flex items-center gap-1 ${
                              activeStationFilterKey === g.key
                                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                            }`}
                          >
                            <span className="font-mono">{formatStationChipLabel(g)}</span>
                            <span className="text-[9.5px] opacity-80">({g.points.length})</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Multi-select Batch Action Bar */}
                {validSelectedIds.length > 0 && (
                  <div className="bg-amber-50 border border-amber-300 rounded-lg p-2.5 space-y-2 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-extrabold text-amber-950">
                        選択中: {validSelectedIds.length}点
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            exportSubsetSIMA(validSelectedIds);
                            setMainMode('export');
                          }}
                          className="min-h-[30px] px-2 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold"
                        >
                          選択SIMA出力
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            exportSubsetAPA(validSelectedIds);
                            setMainMode('export');
                          }}
                          className="min-h-[30px] px-2 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold"
                        >
                          選択APA出力
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            exportSubsetCSV(validSelectedIds);
                            setMainMode('export');
                          }}
                          className="min-h-[30px] px-2 rounded bg-white border border-slate-300 text-slate-800 text-[11px] font-bold"
                        >
                          選択CSV出力
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedIds([])}
                          className="min-h-[30px] px-2 rounded bg-white border border-slate-300 text-slate-600 text-[11px] font-bold"
                        >
                          選択解除
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label="一括変更先種別"
                          value={batchTypeTarget}
                          onChange={(e) => setBatchTypeTarget(e.target.value as PointType)}
                          className="h-8 px-2 rounded border border-amber-300 bg-white text-[11px] font-bold"
                        >
                          <option value="control">基準点</option>
                          <option value="stakeout">測設点</option>
                          <option value="measured">観測点</option>
                          <option value="backsight">後視点</option>
                        </select>
                        <button
                          type="button"
                          onClick={executeBulkTypeChange}
                          className="h-8 px-2.5 rounded bg-white border border-amber-400 text-amber-950 text-[11px] font-bold"
                        >
                          種別を一括変更
                        </button>
                        {onUpdateHiddenPointIds && (
                          <>
                            <button
                              type="button"
                              onClick={() => setBatchVisibility(validSelectedIds, true)}
                              className="h-8 px-2 rounded bg-emerald-50 border border-emerald-300 text-emerald-800 text-[11px] font-bold flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>表示</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setBatchVisibility(validSelectedIds, false)}
                              className="h-8 px-2 rounded bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-bold flex items-center gap-1"
                            >
                              <EyeOff className="w-3.5 h-3.5" />
                              <span>非表示</span>
                            </button>
                          </>
                        )}
                      </div>

                      {!confirmBulkDelete ? (
                        <button
                          type="button"
                          onClick={() => setConfirmBulkDelete(true)}
                          className="h-8 px-2.5 rounded bg-red-50 border border-red-300 text-red-700 text-[11px] font-bold flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>選択点を削除</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-bold text-red-700">
                            {validSelectedIds.length}点を削除しますか？
                          </span>
                          <button
                            type="button"
                            onClick={executeBulkDelete}
                            className="h-8 px-2.5 rounded bg-red-600 text-white text-[11px] font-extrabold"
                          >
                            削除実行
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmBulkDelete(false)}
                            className="h-8 px-2 rounded bg-white border border-slate-300 text-slate-700 text-[11px] font-bold"
                          >
                            取消
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Add Point Form */}
                {showAddForm && (
                  <form
                    onSubmit={handleCreatePoint}
                    className="bg-white rounded-lg border border-slate-200 p-3 space-y-2.5 shadow-sm"
                  >
                    <div className="font-bold text-slate-800">新規座標登録</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="点名"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        className="h-10 px-3 rounded border border-slate-300 bg-slate-50 text-slate-900 font-mono font-bold text-sm"
                      />
                      <select
                        value={newType}
                        onChange={(e) => setNewType(e.target.value as PointType)}
                        className="h-10 px-2.5 rounded border border-slate-300 bg-slate-50 text-slate-900 font-bold text-sm"
                      >
                        <option value="stakeout">測設点</option>
                        <option value="control">基準点</option>
                        <option value="measured">観測点</option>
                      </select>
                      <input
                        type="number"
                        step="0.0001"
                        required
                        placeholder="X (北)"
                        value={newX}
                        onChange={(e) => setNewX(e.target.value)}
                        className="h-10 px-3 rounded border border-slate-300 bg-slate-50 text-slate-900 font-mono tabular-nums text-sm"
                      />
                      <input
                        type="number"
                        step="0.0001"
                        required
                        placeholder="Y (東)"
                        value={newY}
                        onChange={(e) => setNewY(e.target.value)}
                        className="h-10 px-3 rounded border border-slate-300 bg-slate-50 text-slate-900 font-mono tabular-nums text-sm"
                      />
                      <input
                        type="number"
                        step="0.001"
                        placeholder="Z (標高)"
                        value={newZ}
                        onChange={(e) => setNewZ(e.target.value)}
                        className="h-10 px-3 rounded border border-slate-300 bg-slate-50 text-slate-900 font-mono tabular-nums text-sm"
                      />
                      <input
                        type="text"
                        placeholder="コード"
                        value={newCode}
                        onChange={(e) => setNewCode(e.target.value)}
                        className="h-10 px-3 rounded border border-slate-300 bg-slate-50 text-slate-900 text-sm"
                      />
                    </div>
                    <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddForm(false)}
                        className="min-h-[40px] px-4 rounded-lg bg-slate-100 border border-slate-300 text-slate-700 font-bold"
                      >
                        取消
                      </button>
                      <button
                        type="submit"
                        className="min-h-[40px] px-5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                      >
                        登録
                      </button>
                    </div>
                  </form>
                )}

                {/* Visible Points & Map Confirmation Strip */}
                {job.points.length > 0 && (onOpenPointVisibility || onOpenMap || hiddenCount > 0) && (
                  <div
                    className={`rounded-lg border px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5 shadow-2xs ${
                      hiddenCount > 0
                        ? 'border-amber-300 bg-amber-50/90'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`text-[11px] font-extrabold flex items-center gap-1 ${
                          hiddenCount > 0 ? 'text-[#92400E]' : 'text-slate-700'
                        }`}
                      >
                        {hiddenCount > 0 ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                        <span>
                          図面表示 {visiblePointList.length}/{job.points.length}点
                          {hiddenCount > 0 ? ` (除外 ${hiddenCount}点)` : ''}
                        </span>
                      </span>
                      {hiddenCount > 0 && (
                        <div className="flex items-center gap-0.5 bg-white/90 p-0.5 rounded-md border border-amber-300">
                          {(
                            [
                              {id: 'visible', label: `表示 (${visiblePointList.length})`},
                              {id: 'hidden', label: `除外 (${hiddenCount})`},
                              {id: 'all', label: `すべて (${job.points.length})`},
                            ] as const
                          ).map((vf) => (
                            <button
                              key={vf.id}
                              type="button"
                              onClick={() => setVisibilityFilter(vf.id)}
                              className={`min-h-[24px] px-2 rounded text-[10.5px] font-bold whitespace-nowrap ${
                                effectiveVisibilityFilter === vf.id
                                  ? 'bg-[#FACC15] text-slate-950 font-extrabold'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {vf.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onOpenPointVisibility && (
                        <button
                          type="button"
                          onClick={onOpenPointVisibility}
                          className="min-h-[28px] px-2 rounded-md bg-white hover:bg-amber-50 border border-[#CA8A04] text-[#92400E] text-[10.5px] font-extrabold flex items-center gap-1 whitespace-nowrap"
                        >
                          <Eye className="w-3 h-3" />
                          <span>表示点を選択</span>
                        </button>
                      )}
                      {hiddenCount > 0 && onUpdateHiddenPointIds && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateHiddenPointIds([]);
                            setVisibilityFilter('visible');
                            showNotice('除外していたすべての座標点を再表示しました');
                          }}
                          className="min-h-[28px] px-2 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[10.5px] font-bold whitespace-nowrap"
                        >
                          すべて再表示
                        </button>
                      )}
                      {onOpenMap && (
                        <button
                          type="button"
                          onClick={() => onOpenMap()}
                          className="min-h-[28px] px-2.5 rounded-md bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[10.5px] font-extrabold flex items-center gap-1 whitespace-nowrap"
                        >
                          <MapIcon className="w-3 h-3" />
                          <span>図面で確認</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Points List */}
                <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
                  {filteredPoints.length === 0 ? (
                    <div className="p-6 text-center text-slate-500">該当する座標点はありません</div>
                  ) : (
                    filteredPoints.map((pt) =>
                      editingId === pt.id ? (
                        <div key={pt.id} className="p-3 bg-amber-50/70 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              placeholder="点名"
                              className="h-10 px-2.5 rounded border border-slate-300 bg-white text-slate-900 font-mono font-bold text-sm"
                            />
                            <select
                              value={editType}
                              onChange={(e) => setEditType(e.target.value as PointType)}
                              className="h-10 px-2.5 rounded border border-slate-300 bg-white text-slate-900 font-bold text-sm"
                            >
                              <option value="station">器械点</option>
                              <option value="backsight">後視点</option>
                              <option value="control">基準点</option>
                              <option value="stakeout">測設点</option>
                              <option value="measured">観測点</option>
                            </select>
                            <input
                              type="number"
                              step="0.0001"
                              value={editX}
                              onChange={(e) => setEditX(e.target.value)}
                              placeholder="X"
                              className="h-10 px-2.5 rounded border border-slate-300 bg-white text-slate-900 font-mono tabular-nums text-sm"
                            />
                            <input
                              type="number"
                              step="0.0001"
                              value={editY}
                              onChange={(e) => setEditY(e.target.value)}
                              placeholder="Y"
                              className="h-10 px-2.5 rounded border border-slate-300 bg-white text-slate-900 font-mono tabular-nums text-sm"
                            />
                            <input
                              type="number"
                              step="0.001"
                              value={editZ}
                              onChange={(e) => setEditZ(e.target.value)}
                              placeholder="Z"
                              className="h-10 px-2.5 rounded border border-slate-300 bg-white text-slate-900 font-mono tabular-nums text-sm"
                            />
                            <input
                              type="text"
                              value={editCode}
                              onChange={(e) => setEditCode(e.target.value)}
                              placeholder="コード"
                              className="h-10 px-2.5 rounded border border-slate-300 bg-white text-slate-900 text-sm"
                            />
                          </div>
                          <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="min-h-[38px] px-4 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const x = parseFloat(editX);
                                const y = parseFloat(editY);
                                const z = parseFloat(editZ) || 0;
                                if (!editName.trim() || Number.isNaN(x) || Number.isNaN(y)) return;
                                onUpdatePoint?.(pt.id, {
                                  name: editName.trim(),
                                  x,
                                  y,
                                  z,
                                  code: editCode.trim(),
                                  type: editType,
                                });
                                setEditingId(null);
                                showNotice(`${editName.trim()} を更新しました`);
                              }}
                              className="min-h-[38px] px-4 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                            >
                              更新
                            </button>
                          </div>
                        </div>
                      ) : (
                        (() => {
                          const isRowExpanded = expandedPointId === pt.id;
                          const photoCnt = job.photos.filter(
                            (ph) => ph.pointId === pt.id || ph.pointName === pt.name
                          ).length;
                          return (
                            <div
                              key={pt.id}
                              className={`px-2.5 py-1.5 space-y-1.5 ${
                                hiddenIdSet.has(pt.id)
                                  ? 'bg-slate-100/80 opacity-75'
                                  : validSelectedIds.includes(pt.id)
                                  ? 'bg-amber-50/50'
                                  : ''
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-start gap-2 min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={validSelectedIds.includes(pt.id)}
                                    onChange={() => toggleSelectId(pt.id)}
                                    aria-label={`${pt.name}を選択`}
                                    className="mt-0.5 w-4 h-4 accent-[#CA8A04] shrink-0 cursor-pointer"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 font-bold flex-wrap">
                                      <span className="font-mono text-[13px] text-slate-900">
                                        {pt.name}
                                      </span>
                                      {hiddenIdSet.has(pt.id) && (
                                        <span className="text-[9.5px] px-1 py-0.2 rounded bg-slate-200 text-slate-700 border border-slate-300 font-extrabold">
                                          非表示
                                        </span>
                                      )}
                                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200 font-bold">
                                        {typeLabel(pt.type)}
                                      </span>
                                      {pt.code && (
                                        <span className="text-[10.5px] font-normal text-slate-500">
                                          {pt.code}
                                        </span>
                                      )}
                                      {pt.stationName && (
                                        <span className="text-[9.5px] font-mono font-bold text-sky-900 bg-sky-50 px-1 py-0.2 rounded border border-sky-200">
                                          @{pt.stationName}
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-mono text-[10.5px] text-slate-600 tabular-nums mt-0.5 truncate">
                                      X {fmtCoord(pt.x)} · Y {fmtCoord(pt.y)} · Z {fmtHeight(pt.z)}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {hiddenIdSet.has(pt.id) && onUpdateHiddenPointIds ? (
                                    <button
                                      type="button"
                                      onClick={() => togglePointVisibility(pt.id)}
                                      className="h-7 px-2 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10.5px] font-extrabold flex items-center gap-0.5 whitespace-nowrap"
                                    >
                                      <Eye className="w-3 h-3 shrink-0" />
                                      <span>再表示</span>
                                    </button>
                                  ) : (
                                    onOpenMap && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenMap(pt.id)}
                                        className="h-7 px-2 rounded bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-900 text-[10.5px] font-extrabold flex items-center gap-0.5 whitespace-nowrap"
                                      >
                                        <MapIcon className="w-3 h-3 shrink-0" />
                                        <span>図面</span>
                                      </button>
                                    )
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedPointId((prev) => (prev === pt.id ? null : pt.id))
                                    }
                                    aria-expanded={isRowExpanded}
                                    aria-label={`${pt.name}の操作を開く`}
                                    className={`h-7 w-7 rounded border flex items-center justify-center shrink-0 ${
                                      isRowExpanded
                                        ? 'bg-amber-100 border-[#CA8A04] text-slate-950'
                                        : 'bg-slate-100 border-slate-200 text-slate-600 hover:text-slate-900'
                                    }`}
                                  >
                                    {isRowExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5" />
                                    ) : (
                                      <MoreHorizontal className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>

                              {isRowExpanded && (
                                <div className="pl-6 flex flex-wrap items-center gap-1 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setDetailPoint(pt)}
                                    className="h-7 px-2 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[10.5px] font-bold flex items-center gap-1"
                                  >
                                    <Info className="w-3 h-3" />
                                    <span>詳細</span>
                                  </button>
                                  {onUpdateHiddenPointIds && (
                                    <button
                                      type="button"
                                      onClick={() => togglePointVisibility(pt.id)}
                                      className={`h-7 px-2 rounded border text-[10.5px] font-bold flex items-center gap-1 ${
                                        hiddenIdSet.has(pt.id)
                                          ? 'bg-slate-200 border-slate-300 text-slate-700'
                                          : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                      }`}
                                    >
                                      {hiddenIdSet.has(pt.id) ? (
                                        <EyeOff className="w-3 h-3" />
                                      ) : (
                                        <Eye className="w-3 h-3" />
                                      )}
                                      <span>{hiddenIdSet.has(pt.id) ? '表示' : '非表示'}</span>
                                    </button>
                                  )}
                                  {onOpenCameraForPoint && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenCameraForPoint(pt)}
                                      className="h-7 px-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10.5px] font-bold flex items-center gap-1"
                                    >
                                      <Camera className="w-3 h-3" />
                                      <span>{photoCnt > 0 ? `写真 (${photoCnt})` : '写真'}</span>
                                    </button>
                                  )}
                                  {onSetAsStation && (
                                    <button
                                      type="button"
                                      onClick={() => onSetAsStation(pt)}
                                      className="h-7 px-2 rounded bg-amber-50 border border-amber-300 text-[#92400E] text-[10.5px] font-bold"
                                    >
                                      器械点
                                    </button>
                                  )}
                                  {onUpdatePoint && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingId(pt.id);
                                        setEditName(pt.name);
                                        setEditX(String(pt.x));
                                        setEditY(String(pt.y));
                                        setEditZ(String(pt.z));
                                        setEditCode(pt.code);
                                        setEditType(pt.type);
                                      }}
                                      className="h-7 px-2 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[10.5px] font-bold flex items-center gap-1"
                                    >
                                      <Pencil className="w-3 h-3" />
                                      <span>編集</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onDeletePoint(pt.id)}
                                    className="h-7 px-2 rounded bg-red-50 border border-red-200 text-red-700 text-[10.5px] font-bold flex items-center gap-1"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>削除</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })()
                      )
                    )
                  )}
                </div>
              </>
            )}

            {/* ---------- 路線・画地タブ (FIELD-POCKET 測点確認) ---------- */}
            {effectiveCategory === 'lines' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-slate-600">
                    結線・画地・中心線の確認（「測点確認」で単距離・追加距離・面積を確認）
                  </div>
                  {onAddLine && (
                    <button
                      type="button"
                      onClick={() => setShowAddLine((v) => !v)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center gap-1"
                    >
                      <Plus className="w-4 h-4" />
                      <span>結線作成</span>
                    </button>
                  )}
                </div>

                {showAddLine && onAddLine && (
                  <form
                    onSubmit={handleCreateLine}
                    className="bg-white rounded-lg border border-slate-300 p-3 space-y-2.5 shadow-sm"
                  >
                    <div className="font-bold text-slate-900">新規 結線・路線作成</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="路線 / 画地名 (例: 画地A)"
                        value={newLineName}
                        onChange={(e) => setNewLineName(e.target.value)}
                        className="h-9 px-2.5 rounded border border-slate-300 bg-slate-50 text-xs font-bold"
                      />
                      <select
                        value={newLineStyle}
                        onChange={(e) => setNewLineStyle(e.target.value as LineStyleType)}
                        className="h-9 px-2.5 rounded border border-slate-300 bg-slate-50 text-xs font-bold"
                      >
                        <option value="boundary">境界</option>
                        <option value="center">中心線</option>
                        <option value="road">道路端</option>
                        <option value="structure">構造物</option>
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-600">線の色:</span>
                      <button
                        type="button"
                        onClick={() => setNewLineColor(null)}
                        className={`h-6 px-1.5 rounded-md border text-[10px] font-bold inline-flex items-center gap-1 ${
                          newLineColor === null
                            ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950 ring-1 ring-[#CA8A04]'
                            : 'bg-white border-slate-300 text-slate-600'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/80 shrink-0"
                          style={{
                            backgroundColor:
                              newLineStyle === 'boundary'
                                ? '#DC2626'
                                : newLineStyle === 'center'
                                ? '#00529B'
                                : newLineStyle === 'road'
                                ? '#475569'
                                : '#D97706',
                          }}
                        />
                        <span>標準</span>
                      </button>
                      {LINE_COLOR_PRESETS.map((preset) => {
                        const active = newLineColor === preset.hex;
                        return (
                          <button
                            key={preset.hex}
                            type="button"
                            onClick={() => setNewLineColor(preset.hex)}
                            aria-label={`線色: ${preset.label}`}
                            style={{backgroundColor: preset.hex}}
                            className={`w-5 h-5 rounded-md ${preset.swatchClass} border ${
                              active ? 'border-slate-950 ring-2 ring-slate-900 scale-110' : 'border-white/80 opacity-85'
                            }`}
                          />
                        );
                      })}
                    </div>
                    <div className="text-[11px] font-bold text-slate-600">
                      結線する点を順番にタップ ({newLinePtIds.length}点選択中)
                    </div>
                    <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5 p-2 rounded bg-slate-50 border border-slate-200">
                      {job.points.map((p) => {
                        const orderIdx = newLinePtIds.indexOf(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              setNewLinePtIds((prev) =>
                                prev.includes(p.id)
                                  ? prev.filter((id) => id !== p.id)
                                  : [...prev, p.id]
                              )
                            }
                            className={`px-2 py-1 rounded text-[11px] font-mono font-bold border ${
                              orderIdx >= 0
                                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-white border-slate-300 text-slate-700'
                            }`}
                          >
                            {orderIdx >= 0 ? `${orderIdx + 1}. ` : ''}
                            {p.name}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAddLine(false);
                          setNewLinePtIds([]);
                        }}
                        className="min-h-[36px] px-3 rounded-lg bg-slate-100 border border-slate-300 font-bold"
                      >
                        取消
                      </button>
                      <button
                        type="submit"
                        disabled={newLinePtIds.length < 2}
                        className="min-h-[36px] px-4 rounded-lg bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold disabled:opacity-50"
                      >
                        登録 ({newLinePtIds.length}点)
                      </button>
                    </div>
                  </form>
                )}

                {job.alignmentRoute && (
                  <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-extrabold text-amber-950 flex items-center gap-1.5">
                        <Route className="w-4 h-4 text-[#B45309]" />
                        <span>線形ルート: {job.alignmentRoute.name}</span>
                      </div>
                      <div className="text-[11px] font-mono text-amber-900 mt-0.5">
                        測点間隔 {job.alignmentRoute.intervalM}m · 構成点{' '}
                        {job.alignmentRoute.pointIds.length}点
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setInspectLine({
                          id: 'align_preview',
                          name: job.alignmentRoute!.name,
                          style: 'center',
                          pointIds: job.alignmentRoute!.pointIds,
                        })
                      }
                      className="min-h-[34px] px-2.5 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold"
                    >
                      測点確認
                    </button>
                  </div>
                )}

                <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
                  {job.lines.length === 0 ? (
                    <div className="p-6 text-center text-slate-500">
                      結線・路線データはまだありません。「結線作成」または図面/SIMA取込で追加できます。
                    </div>
                  ) : (
                    job.lines.map((ln) => {
                      const pts: SurveyPoint[] =
                        ln.pointIds.length >= 2
                          ? ln.pointIds
                              .map((id) => pointById.get(id))
                              .filter((p): p is SurveyPoint => !!p)
                          : (ln.coords ?? []).map((c, i) => ({
                              id: `${ln.id}_v_${i}`,
                              name: `頂点${i + 1}`,
                              x: c.x,
                              y: c.y,
                              z: 0,
                              code: 'CAD作図',
                              type: 'measured',
                              createdAt: '',
                            }));
                      let lengthM = 0;
                      for (let i = 1; i < pts.length; i++) {
                        lengthM += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
                      }
                      const areaInfo = pts.length >= 3 ? calcPolygonArea(pts) : null;

                      if (editingLineId === ln.id) {
                        return (
                          <div key={ln.id} className="p-3 bg-amber-50/70 space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={editLineName}
                                onChange={(e) => setEditLineName(e.target.value)}
                                className="h-9 px-2.5 rounded border border-slate-300 bg-white font-bold"
                              />
                              <select
                                value={editLineStyle}
                                onChange={(e) => setEditLineStyle(e.target.value as LineStyleType)}
                                className="h-9 px-2.5 rounded border border-slate-300 bg-white font-bold"
                              >
                                <option value="boundary">境界</option>
                                <option value="center">中心線</option>
                                <option value="road">道路端</option>
                                <option value="structure">構造物</option>
                              </select>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-bold text-slate-600">線の色:</span>
                              <button
                                type="button"
                                onClick={() => setEditLineColor(null)}
                                className={`h-6 px-1.5 rounded-md border text-[10px] font-bold inline-flex items-center gap-1 ${
                                  editLineColor === null
                                    ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950 ring-1 ring-[#CA8A04]'
                                    : 'bg-white border-slate-300 text-slate-600'
                                }`}
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-white/80 shrink-0"
                                  style={{
                                    backgroundColor:
                                      editLineStyle === 'boundary'
                                        ? '#DC2626'
                                        : editLineStyle === 'center'
                                        ? '#00529B'
                                        : editLineStyle === 'road'
                                        ? '#475569'
                                        : '#D97706',
                                  }}
                                />
                                <span>標準</span>
                              </button>
                              {LINE_COLOR_PRESETS.map((preset) => {
                                const active = editLineColor === preset.hex;
                                return (
                                  <button
                                    key={preset.hex}
                                    type="button"
                                    onClick={() => setEditLineColor(preset.hex)}
                                    aria-label={`線色: ${preset.label}`}
                                    style={{backgroundColor: preset.hex}}
                                    className={`w-5 h-5 rounded-md ${preset.swatchClass} border ${
                                      active ? 'border-slate-950 ring-2 ring-slate-900 scale-110' : 'border-white/80 opacity-85'
                                    }`}
                                  />
                                );
                              })}
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingLineId(null)}
                                className="min-h-[34px] px-3 rounded bg-white border border-slate-300 font-bold"
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateLine?.(ln.id, {
                                    name: editLineName.trim() || ln.name,
                                    style: editLineStyle,
                                    color: editLineColor ?? undefined,
                                  });
                                  setEditingLineId(null);
                                }}
                                className="min-h-[34px] px-3 rounded bg-[#FACC15] border border-[#CA8A04] font-extrabold"
                              >
                                保存
                              </button>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={ln.id}
                          className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 font-bold text-slate-900">
                              <svg width="10" height="10" className="shrink-0" aria-hidden="true">
                                <circle
                                  cx="5"
                                  cy="5"
                                  r="4.5"
                                  fill={
                                    ln.color ||
                                    (ln.style === 'boundary'
                                      ? '#DC2626'
                                      : ln.style === 'center'
                                      ? '#00529B'
                                      : ln.style === 'road'
                                      ? '#475569'
                                      : '#D97706')
                                  }
                                />
                              </svg>
                              <span>{ln.name}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600">
                                {lineStyleLabel(ln.style)}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 font-mono mt-0.5">
                              構成点 {pts.length}点 · 延長 {fmtDist(lengthM)}m
                              {areaInfo ? ` · 面積 ${fmtArea(areaInfo.areaM2)}㎡` : ''}
                            </div>
                            <div className="text-[10.5px] text-slate-400 font-mono truncate">
                              {pts.map((p) => p.name).join(' → ')}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setInspectLine(ln)}
                              className="min-h-[34px] px-2.5 rounded bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>測点確認</span>
                            </button>
                            {onUpdateLine && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingLineId(ln.id);
                                  setEditLineName(ln.name);
                                  setEditLineStyle(ln.style);
                                  setEditLineColor(ln.color ?? null);
                                }}
                                aria-label={`${ln.name}を編集`}
                                className="min-h-[34px] min-w-[34px] rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {onDeleteLine && (
                              <button
                                type="button"
                                onClick={() => onDeleteLine(ln.id)}
                                aria-label={`${ln.name}を削除`}
                                className="min-h-[34px] min-w-[34px] rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* ---------- 観測野帳タブ ---------- */}
            {effectiveCategory === 'obs' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    {visibleObsSubModes.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setObsSubMode(m.id)}
                        className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-bold border ${
                          effectiveObsSubMode === m.id
                            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        activeStationFilterKey !== 'all'
                          ? exportCombinedByStations('apa', [activeStationFilterKey])
                          : exportCombinedByStations('apa')
                      }
                      className="min-h-[30px] px-2 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold"
                    >
                      {activeStationFilterKey !== 'all'
                        ? 'この器械点APA'
                        : obsStationGroups.length > 1
                        ? '結合APA'
                        : 'APA出力'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        activeStationFilterKey !== 'all'
                          ? exportCombinedByStations('obs_csv', [activeStationFilterKey])
                          : exportCombinedByStations('obs_csv')
                      }
                      className="min-h-[30px] px-2 rounded bg-white border border-slate-300 text-slate-800 text-[11px] font-bold"
                    >
                      {activeStationFilterKey !== 'all'
                        ? 'この器械点CSV'
                        : obsStationGroups.length > 1
                        ? '結合CSV'
                        : '観測CSV'}
                    </button>
                  </div>
                </div>

                {/* Collapsible Station Filter & Combine Export Bar (only when stations have observations) */}
                {obsStationGroups.length > 0 && (
                  <div className="bg-white rounded-lg border border-amber-200 overflow-hidden shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setShowObsTools((v) => !v)}
                      className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-amber-50/50"
                    >
                      <span className="text-[11px] font-extrabold text-slate-800 flex items-center gap-1 min-w-0 truncate">
                        <Compass className="w-3.5 h-3.5 text-[#CA8A04] shrink-0" />
                        <span className="truncate">
                          器械点別・結合出力 ({obsStationGroups.length}設置)
                        </span>
                        {activeStationFilterKey !== 'all' && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-100 border border-amber-300 text-[10px] font-mono text-amber-950 shrink-0">
                            絞込中
                          </span>
                        )}
                      </span>
                      {showObsTools ? (
                        <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                    </button>

                    {showObsTools && (
                      <div className="px-2.5 pb-2.5 pt-1 border-t border-amber-100 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 flex-1">
                            <button
                              type="button"
                              onClick={() => setStationFilterKey('all')}
                              className={`min-h-[28px] px-2 rounded-md text-[10.5px] font-bold whitespace-nowrap border shrink-0 ${
                                activeStationFilterKey === 'all'
                                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                                  : 'bg-slate-50 border-slate-200 text-slate-700'
                              }`}
                            >
                              全器械点 ({effectiveObsSubMode === 'rounds' ? rounds.length : job.observations.length})
                            </button>
                            {obsStationGroups
                              .filter((g) => (effectiveObsSubMode === 'rounds' ? g.rounds.length : g.observations.length) > 0)
                              .map((g) => {
                                const count =
                                  effectiveObsSubMode === 'rounds'
                                    ? g.rounds.length
                                    : g.observations.length;
                                return (
                                  <button
                                    key={g.key}
                                    type="button"
                                    onClick={() => setStationFilterKey(g.key)}
                                    className={`min-h-[28px] px-2 rounded-md text-[10.5px] font-bold whitespace-nowrap border flex items-center gap-1 shrink-0 ${
                                      activeStationFilterKey === g.key
                                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                                        : 'bg-slate-50 border-slate-200 text-slate-700'
                                    }`}
                                  >
                                    {g.isCurrent && (
                                      <span className="px-1 rounded bg-emerald-600 text-white text-[9px] font-extrabold leading-tight">
                                        現
                                      </span>
                                    )}
                                    <span className="font-mono">{formatStationChipLabel(g)}</span>
                                    <span className="text-[10px] opacity-80">({count})</span>
                                  </button>
                                );
                              })}
                          </div>
                          {effectiveObsSubMode === 'single' && (
                            <button
                              type="button"
                              onClick={() => setObsGroupByStation((v) => !v)}
                              className={`min-h-[28px] px-2 rounded-md text-[10.5px] font-bold border shrink-0 ${
                                obsGroupByStation
                                  ? 'bg-amber-100 border-[#CA8A04] text-slate-950 font-extrabold'
                                  : 'bg-slate-50 border-slate-300 text-slate-700'
                              }`}
                            >
                              {obsGroupByStation ? '器械点別 ON' : '一覧表示'}
                            </button>
                          )}
                        </div>

                        {/* Multi-Station Combine Export Bar */}
                        <div className="pt-1.5 border-t border-amber-100 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-[10.5px] font-extrabold text-amber-950">
                              結合して出力 ({combinedStationKeys.length}/{obsStationGroups.length}器械点 · 観測 {combinedApaObsCount}件)
                            </span>
                            {excludedStationKeys.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExcludedStationKeys([])}
                                className="text-[10.5px] font-bold text-[#92400E] underline"
                              >
                                全器械点を選択
                              </button>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {obsStationGroups.map((g) => {
                              const checked = !excludedStationKeys.includes(g.key);
                              return (
                                <button
                                  key={`comb_${g.key}`}
                                  type="button"
                                  onClick={() => toggleStationCombineKey(g.key)}
                                  className={`min-h-[26px] px-2 rounded border text-[10.5px] font-bold flex items-center gap-1 ${
                                    checked
                                      ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                                      : 'bg-slate-50 border-slate-200 text-slate-400 line-through'
                                  }`}
                                >
                                  <Check className={`w-3 h-3 ${checked ? 'text-emerald-600' : 'opacity-25'}`} />
                                  <span className="font-mono">{formatStationChipLabel(g)}</span>
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={combinedStationKeys.length === 0}
                              onClick={() => exportCombinedByStations('apa')}
                              className="min-h-[30px] px-2.5 rounded bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-45 border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>結合APA出力 (.apa)</span>
                            </button>
                            <button
                              type="button"
                              disabled={combinedStationKeys.length === 0}
                              onClick={() => exportCombinedByStations('obs_csv')}
                              className="min-h-[30px] px-2.5 rounded bg-[#047857] hover:bg-[#065F46] disabled:opacity-45 text-white text-[11px] font-bold flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>結合観測CSV</span>
                            </button>
                            <button
                              type="button"
                              disabled={combinedStationKeys.length === 0}
                              onClick={() => exportCombinedByStations('sima')}
                              className="min-h-[30px] px-2.5 rounded bg-white hover:bg-slate-50 disabled:opacity-45 border border-slate-300 text-slate-800 text-[11px] font-bold flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>結合座標SIMA</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {effectiveObsSubMode === 'single' && (() => {
                  const renderObsRow = (o: RawObservation, showStationTag = false) =>
                    editingObsId === o.id ? (
                      <div key={o.id} className="p-2.5 bg-amber-50/70 space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={editObsName}
                            onChange={(e) => setEditObsName(e.target.value)}
                            placeholder="測点名"
                            className="h-9 px-2.5 rounded border border-slate-300 bg-white font-mono font-bold text-xs"
                          />
                          <input
                            type="text"
                            value={editObsCode}
                            onChange={(e) => setEditObsCode(e.target.value)}
                            placeholder="コード"
                            className="h-9 px-2.5 rounded border border-slate-300 bg-white text-xs"
                          />
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingObsId(null)}
                            className="h-8 px-3 rounded bg-white border border-slate-300 font-bold text-[11px]"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateObservation?.(o.id, {
                                targetName: editObsName.trim() || o.targetName,
                                code: editObsCode.trim(),
                              });
                              setEditingObsId(null);
                            }}
                            className="h-8 px-3 rounded bg-[#FACC15] border border-[#CA8A04] font-extrabold text-[11px]"
                          >
                            更新
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        key={o.id}
                        className="p-2 flex items-start justify-between gap-2 font-mono text-[11px]"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-900">
                            <span>
                              {o.targetName} [F{o.face} / {o.code || '観測'}]
                            </span>
                            {showStationTag && o.stationName && (
                              <span className="px-1.5 py-0.2 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[9.5px] font-bold">
                                器械:{o.stationName}
                                {o.backsightName ? `→${o.backsightName}` : ''}
                              </span>
                            )}
                            <span className="text-slate-400">{o.timestamp}</span>
                          </div>
                          <div className="text-slate-600">
                            HA {formatDMS(o.haRad)} · VA {formatDMS(o.vaRad)} · SD{' '}
                            {fmtDist(o.sd)}m · HT {o.htUnset ? '設定なし' : `${fmtHeight(o.ht)}m`}
                          </div>
                          <div className="text-[#B45309]">
                            HD {fmtDist(o.hd)}m · X {fmtCoord(o.x)} · Y{' '}
                            {fmtCoord(o.y)} · Z {fmtHeight(o.z)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onUpdateObservation && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingObsId(o.id);
                                setEditObsName(o.targetName);
                                setEditObsCode(o.code);
                              }}
                              aria-label="観測点を編集"
                              className="min-h-[28px] min-w-[28px] rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onDeleteObservation && (
                            <button
                              type="button"
                              onClick={() => onDeleteObservation(o.id)}
                              aria-label="観測データを削除"
                              className="min-h-[28px] min-w-[28px] rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );

                  const targetGroups =
                    activeStationFilterKey === 'all'
                      ? obsGroupByStation
                        ? stationGroups.filter((g) => g.observations.length > 0)
                        : []
                      : stationGroups.filter(
                          (g) => g.key === activeStationFilterKey && g.observations.length > 0
                        );

                  if (activeStationFilterKey !== 'all' || obsGroupByStation) {
                    return (
                      <div className="space-y-2">
                        {targetGroups.map((grp) => {
                          const isCollapsed = collapsedObsStationKeys.includes(grp.key);
                          return (
                            <div
                              key={grp.key}
                              className="bg-white rounded-lg border border-slate-300 overflow-hidden shadow-sm"
                            >
                              <div className="px-2.5 py-1.5 bg-[#FEFCE8] border-b border-amber-200 flex flex-wrap items-center justify-between gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => toggleObsStationCollapse(grp.key)}
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <div className="flex items-center gap-1.5 font-extrabold text-slate-950 text-xs">
                                    {isCollapsed ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                                    ) : (
                                      <ChevronUp className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                                    )}
                                    <span className="font-mono">器械点: {grp.stationName}</span>
                                    {grp.isCurrent && (
                                      <span className="px-1.5 py-0.2 rounded bg-emerald-100 border border-emerald-300 text-emerald-900 text-[9.5px] font-extrabold">
                                        現
                                      </span>
                                    )}
                                    {grp.setupAt && (
                                      <span className="font-mono text-[10px] text-slate-500 font-semibold">
                                        {grp.setupAt}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] font-mono text-slate-600 mt-0.5 pl-5 truncate">
                                    後視点: {grp.backsightName || '未設定'}
                                    {grp.stationSetup
                                      ? ` · HI ${
                                          grp.stationSetup.hiUnset
                                            ? '設定なし'
                                            : `${fmtHeight(grp.stationSetup.hi)}m`
                                        } · X ${fmtCoord(grp.stationSetup.stationX)} Y ${fmtCoord(grp.stationSetup.stationY)} Z ${fmtHeight(grp.stationSetup.stationZ)}`
                                      : ''}
                                  </div>
                                </button>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {onEditStationGroup && grp.key !== 'unassigned' && (
                                    <button
                                      type="button"
                                      onClick={() => setEditingStationGroupKey(grp.key)}
                                      className="min-h-[26px] px-2 rounded bg-white hover:bg-amber-100 border border-[#CA8A04] text-[#92400E] text-[10px] font-extrabold flex items-center gap-1 whitespace-nowrap"
                                    >
                                      <Pencil className="w-3 h-3 shrink-0" />
                                      <span>器械・後視変更</span>
                                    </button>
                                  )}
                                  <span className="px-1.5 py-0.5 rounded bg-white border border-amber-300 font-mono text-[10.5px] font-extrabold text-amber-900 shrink-0">
                                    {grp.observations.length}件
                                  </span>
                                </div>
                              </div>
                              {!isCollapsed && (
                                <div className="divide-y divide-slate-200">
                                  {grp.observations.map((o) => renderObsRow(o, false))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  }

                  return (
                    <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
                      {job.observations.map((o) => renderObsRow(o, true))}
                    </div>
                  );
                })()}

                {effectiveObsSubMode === 'rounds' && (() => {
                  const visibleRounds =
                    activeStationFilterKey === 'all'
                      ? rounds
                      : stationGroups.find((g) => g.key === activeStationFilterKey)?.rounds ?? [];
                  return (
                  <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
                    {visibleRounds.length === 0 ? (
                      <div className="p-6 text-center text-slate-500">
                        {activeStationFilterKey === 'all'
                          ? '対回観測データはまだありません。「電子野帳」から観測できます。'
                          : 'この器械点での対回観測データはありません。'}
                      </div>
                    ) : (
                      visibleRounds.map((r) => {
                        const expanded = expandedRoundId === r.id;
                        return (
                          <div key={r.id} className="p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setExpandedRoundId(expanded ? null : r.id)}
                                className="text-left min-w-0 flex-1"
                              >
                                <div className="font-bold text-slate-900">
                                  器械: {r.stationName}
                                  {r.backsightName ? ` (後視: ${r.backsightName})` : ''} · {r.grade} ({r.roundCount}対回)
                                </div>
                                <div className="text-[11px] font-mono text-[#92400E]">
                                  視準方向: {r.entries.length}件 · {r.createdAt.slice(0, 16)}
                                </div>
                              </button>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setExpandedRoundId(expanded ? null : r.id)}
                                  className="h-8 px-2.5 rounded bg-slate-100 border border-slate-300 text-[11px] font-bold"
                                >
                                  {expanded ? '閉じる' : '詳細'}
                                </button>
                                {onDeleteRound && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteRound(r.id)}
                                    aria-label="対回記録を削除"
                                    className="h-8 w-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            {expanded && (
                              <div className="overflow-x-auto border border-slate-200 rounded">
                                <table className="w-full text-[10.5px] font-mono">
                                  <thead className="bg-slate-50 text-slate-600">
                                    <tr>
                                      <th className="px-2 py-1 text-left">方向(対回)</th>
                                      <th className="px-2 py-1 text-right">平均水平角</th>
                                      <th className="px-2 py-1 text-right">平均斜距離</th>
                                      <th className="px-2 py-1 text-right">較差(秒/mm)</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {r.entries.map((en, i) => (
                                      <tr key={`${r.id}_${i}`}>
                                        <td className="px-2 py-1 font-bold">
                                          {en.targetName} (R{en.roundNumber})
                                        </td>
                                        <td className="px-2 py-1 text-right">
                                          {formatDMS(en.meanHaRad)}
                                        </td>
                                        <td className="px-2 py-1 text-right">
                                          {fmtDist(en.meanSd)}m
                                        </td>
                                        <td className="px-2 py-1 text-right">
                                          {en.dHzSec.toFixed(1)}″ / {en.dHdMm.toFixed(1)}mm
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                  );
                })()}

                {effectiveObsSubMode === 'resection' && (
                  <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
                    {resectionObs.length === 0 ? (
                      <div className="p-6 text-center text-slate-500">
                        後方交会の視準履歴はありません。
                      </div>
                    ) : (
                      resectionObs.map((ro) => (
                        <div key={ro.id} className="p-2.5 font-mono text-[11px] space-y-0.5">
                          <div className="font-bold text-slate-900">
                            視準点: {ro.pointName} (HT {ro.htUnset ? '設定なし' : `${fmtHeight(ro.ht)}m`})
                          </div>
                          <div className="text-slate-600">
                            HA {formatDMS(ro.haRad)} · VA {formatDMS(ro.vaRad)} · SD{' '}
                            {fmtDist(ro.sd)}m
                          </div>
                          <div className="text-slate-500">
                            既知座標 X {fmtCoord(ro.x)} · Y{' '}
                            {fmtCoord(ro.y)} · Z {fmtHeight(ro.z)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ---------- 縦横断タブ ---------- */}
            {effectiveCategory === 'cross' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-600">
                    縦横断観測データ一覧 ({crossSections.length}断面)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={crossSections.length === 0}
                      onClick={() =>
                        runExport(
                          `${job.name}_cross.sim`,
                          exportCrossSectionsToSIMA(job),
                          'text/plain;charset=utf-8',
                          `縦横断SIMAを出力しました (${crossSections.length}断面)`
                        )
                      }
                      className="min-h-[32px] px-2.5 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold disabled:opacity-50"
                    >
                      縦横断SIMA
                    </button>
                    <button
                      type="button"
                      disabled={crossSections.length === 0}
                      onClick={() =>
                        runExport(
                          `${job.name}_cross.csv`,
                          exportCrossSectionsToCSV(job),
                          'text/csv;charset=utf-8',
                          `縦横断CSVを出力しました (${crossSections.length}断面)`
                        )
                      }
                      className="min-h-[32px] px-2.5 rounded bg-white border border-slate-300 text-slate-800 text-[11px] font-bold disabled:opacity-50"
                    >
                      縦横断CSV
                    </button>
                  </div>
                </div>

                <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
                  {crossSections.length === 0 ? (
                    <div className="p-6 text-center text-slate-500">
                      縦横断観測データはまだありません。「縦横断観測」から記録できます。
                    </div>
                  ) : (
                    crossSections.map((cs) => {
                      const expanded = expandedCrossId === cs.id;
                      return (
                        <div key={cs.id} className="p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setExpandedCrossId(expanded ? null : cs.id)}
                              className="text-left flex-1 min-w-0"
                            >
                              <div className="font-bold text-slate-900">
                                {cs.stationLabel} (追加距離 {fmtDist(cs.chainageM)}m)
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                モード: {cs.mode} · 地形点 {cs.samples.length}点
                              </div>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setExpandedCrossId(expanded ? null : cs.id)}
                                className="h-8 px-2.5 rounded bg-slate-100 border border-slate-300 text-[11px] font-bold"
                              >
                                {expanded ? '閉じる' : '展開'}
                              </button>
                              {onDeleteCrossSection && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteCrossSection(cs.id)}
                                  aria-label="断面を削除"
                                  className="h-8 w-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          {expanded && (
                            <div className="overflow-x-auto border border-slate-200 rounded">
                              <table className="w-full text-[10.5px] font-mono">
                                <thead className="bg-slate-50 text-slate-600">
                                  <tr>
                                    <th className="px-2 py-1 text-left">点名</th>
                                    <th className="px-2 py-1 text-left">種別</th>
                                    <th className="px-2 py-1 text-right">離れ(m)</th>
                                    <th className="px-2 py-1 text-right">標高Z</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {[...cs.samples]
                                    .sort((a, b) => a.offsetM - b.offsetM)
                                    .map((s) => (
                                      <tr key={s.id}>
                                        <td className="px-2 py-1 font-bold">{s.pointName}</td>
                                        <td className="px-2 py-1">{s.kind || '-'}</td>
                                        <td className="px-2 py-1 text-right">
                                          {s.offsetM >= 0 ? `+${fmtDist(s.offsetM)}` : fmtDist(s.offsetM)}
                                        </td>
                                        <td className="px-2 py-1 text-right font-bold">
                                          {fmtHeight(s.elevationZ)}
                                        </td>
                                      </tr>
                                    ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* ---------- 検測・辺長タブ ---------- */}
            {effectiveCategory === 'insp' && (
              <div className="space-y-2.5">
                {job.inspections.length > 0 && (
                  <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
                    <div className="px-3 py-2 bg-slate-50 font-bold text-slate-700">
                      検測履歴 ({job.inspections.length}件)
                    </div>
                    {job.inspections.map((r) => (
                      <div key={r.id} className="p-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-900">
                            {r.pointAName} - {r.pointBName}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            設計 {fmtDist(r.coordDist)}m / 実測 {fmtDist(r.measuredDist)}m
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-mono font-bold px-2 py-0.5 rounded ${
                              r.passed
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-red-50 text-red-700 border border-red-200'
                            }`}
                          >
                            {r.diffMm >= 0 ? '+' : ''}
                            {r.diffMm.toFixed(1)} mm
                          </span>
                          {onDeleteInspection && (
                            <button
                              type="button"
                              onClick={() => onDeleteInspection(r.id)}
                              aria-label="検測を削除"
                              className="h-8 w-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {job.tieHistory.length > 0 && (
                  <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
                    <div className="px-3 py-2 bg-slate-50 font-bold text-slate-700">
                      放射・対辺計算履歴 ({job.tieHistory.length}件)
                    </div>
                    {job.tieHistory.map((t) => (
                      <div key={t.id} className="p-2.5 flex items-center justify-between gap-2">
                        <div className="font-mono text-[11px]">
                          <div className="font-bold text-slate-900 text-xs">
                            {t.fromName} → {t.toName}
                          </div>
                          <div className="text-slate-600">
                            HD {fmtDist(t.hd)}m · SD {fmtDist(t.sd)}m · ΔZ{' '}
                            {t.dz >= 0 ? `+${fmtHeight(t.dz)}` : fmtHeight(t.dz)}m · 勾配{' '}
                            {t.slopePct.toFixed(2)}%
                          </div>
                        </div>
                        {onDeleteTie && (
                          <button
                            type="button"
                            onClick={() => onDeleteTie(t.id)}
                            aria-label="対辺履歴を削除"
                            className="h-8 w-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ---------- 図面・構造物タブ ---------- */}
            {effectiveCategory === 'cad' && (
              <div className="space-y-3">
                {onOpenSettingsGis && (
                  <div className="bg-amber-50/80 rounded-lg border border-amber-200 px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-700 font-bold">
                      GISデータ(GeoJSON / GIS-CSV / PMTiles)は「設定・接続」で管理します
                    </span>
                    <button
                      type="button"
                      onClick={onOpenSettingsGis}
                      className="shrink-0 h-7 px-2.5 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold"
                    >
                      設定・接続(GIS) →
                    </button>
                  </div>
                )}

                <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-200 overflow-hidden shadow-sm">
                  <div className="px-3 py-2 bg-slate-50 font-bold text-slate-700">
                    構造物断面 / CADメモ ({structures.length + memos.length}件)
                  </div>
                  {structures.length === 0 && memos.length === 0 ? (
                    <div className="p-4 text-center text-slate-500">
                      登録された構造物断面・CADメモはありません
                    </div>
                  ) : (
                    <>
                      {structures.map((st) => (
                        <div key={st.id} className="p-2.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">
                              [構造物] {st.label} ({st.pointName || '-'})
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              W {st.widthMm}mm × H {st.depthMm}mm · 天端Z {fmtHeight(st.topZ)}
                            </div>
                          </div>
                          {onDeleteStructure && (
                            <button
                              type="button"
                              onClick={() => onDeleteStructure(st.id)}
                              className="h-8 w-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      {memos.map((m) => (
                        <div key={m.id} className="p-2.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">
                              [メモ] {m.text || '(手描きスケッチ)'}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              X {fmtCoord(m.x)} · Y {fmtCoord(m.y)}
                            </div>
                          </div>
                          {onDeleteMemo && (
                            <button
                              type="button"
                              onClick={() => onDeleteMemo(m.id)}
                              className="h-8 w-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* ---------- 写真タブ ---------- */}
            {effectiveCategory === 'photos' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-600">
                    現場写真一覧 ({job.photos.length}枚)
                  </span>
                  {onOpenCamera && (
                    <button
                      type="button"
                      onClick={onOpenCamera}
                      className="min-h-[34px] px-3 rounded-lg bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center gap-1"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>カメラ起動</span>
                    </button>
                  )}
                </div>
                {job.photos.length === 0 ? (
                  <div className="bg-white rounded-lg border border-slate-200 p-6 text-center text-slate-500">
                    保存された写真はありません
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {job.photos.map((ph) => (
                      <div
                        key={ph.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setPreviewZoomStep(0);
                          setPreviewPhoto(ph);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setPreviewZoomStep(0);
                            setPreviewPhoto(ph);
                          }
                        }}
                        className="group bg-white rounded-lg border border-slate-200 hover:border-[#CA8A04] overflow-hidden shadow-xs flex flex-col cursor-pointer transition-colors text-left"
                      >
                        <div className="relative h-36 bg-slate-100 flex items-center justify-center overflow-hidden">
                          {ph.dataUrl ? (
                            <img
                              src={ph.dataUrl}
                              alt={ph.name}
                              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
                            />
                          ) : (
                            <ImageIcon className="w-8 h-8 text-slate-400" />
                          )}
                          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-slate-900/70 text-white text-[10px] font-bold flex items-center gap-1 opacity-90 group-hover:opacity-100">
                            <ZoomIn className="w-3 h-3" />
                            <span>プレビュー</span>
                          </span>
                        </div>
                        <div className="p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{ph.name}</div>
                            <div className="text-[11px] text-slate-500 font-mono truncate">
                              {ph.pointName ? `測点: ${ph.pointName} · ` : ''}
                              {ph.sizeKb}KB
                            </div>
                          </div>
                          {onDeletePhoto && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeletePhoto(ph.id);
                              }}
                              aria-label={`${ph.name}を削除`}
                              className="h-8 w-8 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 hover:text-red-600 shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {/* ==================== MODE 2: ファイル出力 (FIELD-POCKET 基本操作-242+) ==================== */}
      {mainMode === 'export' && (() => {
        const effectiveExportScope: 'all' | 'visible' | 'selected' =
          exportScope === 'selected' && validSelectedIds.length > 0
            ? 'selected'
            : exportScope === 'visible' && hiddenCount > 0
            ? 'visible'
            : 'all';
        const exportTargetIds =
          effectiveExportScope === 'selected'
            ? validSelectedIds
            : effectiveExportScope === 'visible'
            ? visiblePointList.map((p) => p.id)
            : undefined;
        return (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 text-xs">
          {/* Scope Selector (only shown when hidden or selected points exist) */}
          {(hiddenCount > 0 || validSelectedIds.length > 0) && (
            <div className="bg-white rounded-xl border border-slate-300 p-2.5 space-y-1.5 shadow-xs">
              <div className="font-extrabold text-slate-900">出力範囲</div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setExportScope('all')}
                  className={`min-h-[32px] px-2.5 rounded-lg border font-bold ${
                    effectiveExportScope === 'all'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                      : 'bg-slate-50 border-slate-300 text-slate-700'
                  }`}
                >
                  全座標点 ({job.points.length}点)
                </button>
                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setExportScope('visible')}
                    className={`min-h-[32px] px-2.5 rounded-lg border font-bold ${
                      effectiveExportScope === 'visible'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    表示中の点のみ ({visiblePointList.length}点)
                  </button>
                )}
                {validSelectedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExportScope('selected')}
                    className={`min-h-[32px] px-2.5 rounded-lg border font-bold ${
                      effectiveExportScope === 'selected'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    チェック選択点のみ ({validSelectedIds.length}点)
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Collapsible Station Combine Selector Card (only when observations/rounds exist) */}
          {obsStationGroups.length > 0 && (
            <div className="bg-white rounded-xl border border-amber-300 overflow-hidden shadow-xs">
              <button
                type="button"
                onClick={() => setShowExportCombine((v) => !v)}
                className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-amber-50/40"
              >
                <div className="flex items-center gap-1.5 font-extrabold text-slate-900 min-w-0 truncate">
                  <Compass className="w-4 h-4 text-[#CA8A04] shrink-0" />
                  <span className="truncate">
                    器械点結合出力 ({combinedStationKeys.length}/{obsStationGroups.length}設置 · {combinedApaObsCount}件)
                  </span>
                </div>
                {showExportCombine ? (
                  <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                )}
              </button>
              {showExportCombine && (
                <div className="px-3 pb-3 pt-1.5 border-t border-amber-100 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {obsStationGroups.map((g) => {
                        const checked = !excludedStationKeys.includes(g.key);
                        return (
                          <button
                            key={`exp_st_${g.key}`}
                            type="button"
                            onClick={() => toggleStationCombineKey(g.key)}
                            className={`min-h-[28px] px-2 rounded-lg border text-[11px] font-bold flex items-center gap-1 ${
                              checked
                                ? 'bg-emerald-50 border-emerald-400 text-emerald-950'
                                : 'bg-slate-50 border-slate-200 text-slate-400 line-through'
                            }`}
                          >
                            <Check
                              className={`w-3.5 h-3.5 ${
                                checked ? 'text-emerald-600' : 'opacity-25'
                              }`}
                            />
                            {g.isCurrent && (
                              <span className="px-1 rounded bg-emerald-600 text-white text-[9px] font-extrabold">
                                現
                              </span>
                            )}
                            <span className="font-mono">{formatStationChipLabel(g)}</span>
                            <span className="text-[10px] opacity-80">
                              ({g.observations.length + g.rounds.length})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {excludedStationKeys.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setExcludedStationKeys([])}
                        className="text-[11px] font-bold text-[#92400E] underline"
                      >
                        全器械点を選択
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      disabled={combinedStationKeys.length === 0}
                      onClick={() => exportCombinedByStations('apa')}
                      className="min-h-[34px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-45 border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>結合APA出力</span>
                    </button>
                    <button
                      type="button"
                      disabled={combinedStationKeys.length === 0}
                      onClick={() => exportCombinedByStations('obs_csv')}
                      className="min-h-[34px] px-3 rounded-lg bg-[#047857] hover:bg-[#065F46] disabled:opacity-45 text-white font-bold flex items-center justify-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>結合観測CSV</span>
                    </button>
                    <button
                      type="button"
                      disabled={combinedStationKeys.length === 0 || job.points.length === 0}
                      onClick={() => exportCombinedByStations('sima')}
                      className="min-h-[34px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-45 border border-slate-300 text-slate-900 font-bold flex items-center justify-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>結合SIMA出力</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 1. SIMA Export Card (only when points > 0) */}
          {job.points.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-300 p-2.5 space-y-2 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowExportOptions((v) => !v)}
                  className="flex items-center gap-1.5 font-extrabold text-slate-900 text-left min-w-0"
                >
                  <FileText className="w-4 h-4 text-[#CA8A04] shrink-0" />
                  <span className="truncate">座標・画地 SIMA (.sim)</span>
                  {showExportOptions ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => exportSubsetSIMA(exportTargetIds)}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center gap-1 shrink-0"
                >
                  <Download className="w-4 h-4" />
                  <span>SIMA出力</span>
                </button>
              </div>
              {showExportOptions && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-slate-100">
                  <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200 font-bold">
                    <span>測地成果</span>
                    <select
                      value={simaDatum}
                      onChange={(e) =>
                        setSimaDatum(e.target.value as '省略' | '測地成果2011' | '測地成果2024')
                      }
                      className="bg-white border border-slate-300 rounded px-2 py-1 text-[11px] font-bold"
                    >
                      <option value="測地成果2011">測地成果2011</option>
                      <option value="測地成果2024">測地成果2024</option>
                      <option value="省略">省略</option>
                    </select>
                  </label>
                  <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200 font-bold cursor-pointer">
                    <span>画地・路線 (B00/B01) を含める</span>
                    <input
                      type="checkbox"
                      checked={simaIncludeLines}
                      onChange={(e) => setSimaIncludeLines(e.target.checked)}
                      className="w-4 h-4 accent-[#CA8A04]"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {/* 2. JSIMA APA Export Card (only when points or observations > 0) */}
          {(job.points.length > 0 || combinedApaObsCount > 0) && (
            <div className="bg-white rounded-xl border border-amber-300 p-2.5 space-y-2 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowExportOptions((v) => !v)}
                  className="flex items-center gap-1.5 font-extrabold text-slate-900 text-left min-w-0"
                >
                  <FileCode2 className="w-4 h-4 text-[#CA8A04] shrink-0" />
                  <span className="truncate">観測データ APA (.apa)</span>
                  {showExportOptions ? (
                    <ChevronUp className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => exportSubsetAPA(exportTargetIds)}
                  className="min-h-[36px] px-3.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center gap-1 shrink-0"
                >
                  <Download className="w-4 h-4" />
                  <span>APA出力</span>
                </button>
              </div>
              {showExportOptions && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-amber-100">
                  {job.points.length > 0 && (
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200 font-bold cursor-pointer">
                      <span>座標 (G) ({exportTargetIds ? exportTargetIds.length : job.points.length}点)</span>
                      <input
                        type="checkbox"
                        checked={apaIncludeCoords}
                        onChange={(e) => setApaIncludeCoords(e.target.checked)}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                    </label>
                  )}
                  {combinedApaObsCount > 0 && (
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200 font-bold cursor-pointer">
                      <span>観測 (F) ({combinedApaObsCount}件)</span>
                      <input
                        type="checkbox"
                        checked={apaIncludeObs}
                        onChange={(e) => setApaIncludeObs(e.target.checked)}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3. CSV / CrossSection / Backup Export Grid (hide 0-count items) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {job.points.length > 0 && (
              <div className="bg-white rounded-xl border border-slate-300 p-2.5 space-y-2 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-extrabold text-slate-900 flex items-center gap-1.5">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                    <span>座標 CSV出力</span>
                  </div>
                  <select
                    aria-label="CSV座標並び順"
                    value={csvExportOrder}
                    onChange={(e) => setCsvExportOrder(e.target.value as 'XY' | 'YX')}
                    className="h-7 px-2 rounded border border-slate-300 bg-slate-50 text-[11px] font-bold"
                  >
                    <option value="XY">X → Y</option>
                    <option value="YX">Y → X</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => exportSubsetCSV(exportTargetIds)}
                  className="w-full min-h-[36px] rounded-lg bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1"
                >
                  <Download className="w-4 h-4" />
                  <span>座標CSV保存</span>
                </button>
              </div>
            )}

            {combinedApaObsCount > 0 && (
              <div className="bg-white rounded-xl border border-slate-300 p-2.5 space-y-2 shadow-xs">
                <div className="font-extrabold text-slate-900">
                  観測生データ CSV ({combinedApaObsCount}件)
                </div>
                <button
                  type="button"
                  onClick={() => exportCombinedByStations('obs_csv')}
                  className="w-full min-h-[36px] rounded-lg bg-[#047857] text-white font-bold flex items-center justify-center gap-1"
                >
                  <Download className="w-4 h-4" />
                  <span>観測CSV保存</span>
                </button>
              </div>
            )}

            {crossSections.length > 0 && (
              <div className="bg-white rounded-xl border border-slate-300 p-2.5 space-y-2 shadow-xs">
                <div className="font-extrabold text-slate-900">
                  縦横断データ ({crossSections.length}断面)
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      runExport(
                        `${job.name}_cross.sim`,
                        exportCrossSectionsToSIMA(job),
                        'text/plain;charset=utf-8',
                        `縦横断SIMAを出力しました`
                      )
                    }
                    className="min-h-[34px] rounded-lg bg-slate-100 border border-slate-300 text-slate-900 font-bold"
                  >
                    縦横断 SIMA
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runExport(
                        `${job.name}_cross.csv`,
                        exportCrossSectionsToCSV(job),
                        'text/csv;charset=utf-8',
                        `縦横断CSVを出力しました`
                      )
                    }
                    className="min-h-[34px] rounded-lg bg-slate-100 border border-slate-300 text-slate-900 font-bold"
                  >
                    縦横断 CSV
                  </button>
                </div>
              </div>
            )}

            <div className="bg-white rounded-xl border border-slate-300 p-2.5 space-y-2 shadow-xs">
              <div className="font-extrabold text-slate-900">現場まるごとバックアップ</div>
              <button
                type="button"
                onClick={() =>
                  runExport(
                    `${job.name}.s5job.json`,
                    JSON.stringify(job, null, 2),
                    'application/json',
                    `${job.name}.s5job.json を保存しました`
                  )
                }
                className="w-full min-h-[36px] rounded-lg bg-[#1E293B] text-white font-bold flex items-center justify-center gap-1"
              >
                <Download className="w-4 h-4" />
                <span>.s5job.json 保存</span>
              </button>
            </div>
          </div>

          {/* Export Preview Box */}
          {exportPreview && (
            <div className="bg-white rounded-xl border border-slate-300 p-3 space-y-2 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-extrabold text-slate-900 truncate">
                  出力内容 ({exportPreview.filename} · {exportPreview.lineCount}行)
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(exportPreview.content);
                        setCopiedPreview(true);
                      } catch {
                        setCopiedPreview(false);
                      }
                    }}
                    className="min-h-[30px] px-2.5 rounded bg-slate-100 border border-slate-300 text-[11px] font-bold flex items-center gap-1"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedPreview ? 'コピー済' : 'コピー'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      triggerFileDownload(
                        exportPreview.filename,
                        exportPreview.content,
                        exportPreview.mime
                      )
                    }
                    className="min-h-[30px] px-2.5 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>再保存</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExportPreview(null)}
                    aria-label="プレビューを閉じる"
                    className="p-1 text-slate-500"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <textarea
                readOnly
                value={exportPreview.content}
                rows={8}
                className="w-full p-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-800 leading-relaxed resize-y"
              />
            </div>
          )}
        </div>
        );
      })()}

      {/* ==================== MODE 3: ファイル入力 ==================== */}
      {mainMode === 'import' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          {/* Import behavior + Settings */}
          <div className="bg-white rounded-xl border border-slate-300 p-3 flex flex-wrap items-center justify-between gap-2 shadow-xs">
            <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={importSettings.replaceExisting}
                onChange={(e) => onUpdateImportSettings?.({replaceExisting: e.target.checked})}
                className="w-4 h-4 accent-[#CA8A04]"
              />
              <span>既存座標をクリアして取込（別現場データ読込時に推奨）</span>
            </label>
            <button
              type="button"
              onClick={() => setShowImportCfgModal(true)}
              className="min-h-[34px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 font-bold flex items-center gap-1"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>取込設定 ({importSettings.coordOrder})</span>
            </button>
          </div>

          {/* Standard Survey File Imports */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => triggerSurveyImport('sima')}
              className="min-h-[84px] rounded-xl bg-[#FEF08A] hover:bg-[#FDE047] border border-[#CA8A04] text-amber-950 p-2 flex flex-col items-center justify-center gap-1 shadow-xs"
            >
              <Upload className="w-5 h-5" />
              <span className="font-extrabold">SIMA入力</span>
              <span className="text-[10px]">.sim / 画地B00</span>
            </button>
            <button
              type="button"
              onClick={() => triggerSurveyImport('apa')}
              className="min-h-[84px] rounded-xl bg-[#FEF08A] hover:bg-[#FDE047] border border-[#CA8A04] text-amber-950 p-2 flex flex-col items-center justify-center gap-1 shadow-xs"
            >
              <Upload className="w-5 h-5" />
              <span className="font-extrabold">APA入力</span>
              <span className="text-[10px]">.apa (G座標/F観測)</span>
            </button>
            <button
              type="button"
              onClick={() => triggerSurveyImport('csv')}
              className="min-h-[84px] rounded-xl bg-[#FEF08A] hover:bg-[#FDE047] border border-[#CA8A04] text-amber-950 p-2 flex flex-col items-center justify-center gap-1 shadow-xs"
            >
              <Upload className="w-5 h-5" />
              <span className="font-extrabold">CSV入力</span>
              <span className="text-[10px]">変換後列自動優先</span>
            </button>
          </div>

          {/* GIS link to Settings & Connection */}
          {onOpenSettingsGis && (
            <div className="bg-white rounded-xl border border-amber-300 p-3 flex flex-wrap items-center justify-between gap-2 shadow-xs">
              <div>
                <div className="flex items-center gap-1.5 font-extrabold text-[#92400E]">
                  <Globe className="w-4 h-4 shrink-0" />
                  <span>GISデータ管理 (GeoJSON / GIS-CSV / PMTiles)</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  GISレイヤの読込・表示切替・既知点登録は「設定・接続」で行います
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenSettingsGis}
                className="min-h-[38px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-xs whitespace-nowrap"
              >
                設定・接続 (GIS) へ →
              </button>
            </div>
          )}

          {/* Job Backup Restore */}
          {onRestoreJobBackup && (
            <div className="bg-white rounded-xl border border-slate-300 p-3 flex items-center justify-between gap-2 shadow-xs">
              <div>
                <div className="font-extrabold text-slate-900">現場バックアップ復元</div>
                <div className="text-[11px] text-slate-500">.s5job.json から現場全体を復元</div>
              </div>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-400 font-bold flex items-center gap-1.5"
              >
                <Upload className="w-4 h-4" />
                <span>ファイル選択</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* ==================== MODAL: 座標詳細 (FIELD-POCKET 詳細画面) ==================== */}
      {detailPoint && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-xl bg-white shadow-2xl overflow-hidden border border-slate-200 pb-safe">
            <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex items-center justify-between">
              <div>
                <span className="font-mono text-base font-extrabold text-slate-900">
                  {detailPoint.name}
                </span>
                <span className="ml-2 text-xs font-bold text-slate-500">
                  {typeLabel(detailPoint.type)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDetailPoint(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              {(() => {
                const ll = planeRectToLatLon(detailPoint.x, detailPoint.y, activeZone);
                const photoCnt = job.photos.filter(
                  (ph) => ph.pointId === detailPoint.id || ph.pointName === detailPoint.name
                ).length;
                const obsCnt = job.observations.filter(
                  (o) => o.pointId === detailPoint.id || o.targetName === detailPoint.name
                ).length;
                return (
                  <>
                    <div className="bg-slate-50 rounded-lg border border-slate-200 p-3 font-mono space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-500">X (北)</span>
                        <span className="font-bold text-slate-900">
                          {fmtCoord(detailPoint.x)} m
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Y (東)</span>
                        <span className="font-bold text-slate-900">
                          {fmtCoord(detailPoint.y)} m
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Z (標高)</span>
                        <span className="font-bold text-slate-900">{fmtHeight(detailPoint.z)} m</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-slate-200 text-[11px]">
                        <span className="text-slate-500">経緯度 (第{activeZone}系)</span>
                        <span className="text-slate-700">
                          {ll.lat.toFixed(6)}°, {ll.lon.toFixed(6)}°
                        </span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] bg-white border border-slate-200 rounded-lg p-2.5">
                      <div>
                        <span className="text-slate-400">コード:</span>{' '}
                        <span className="font-bold">{detailPoint.code || '-'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400">写真/観測:</span>{' '}
                        <span className="font-bold">
                          {photoCnt}枚 / {obsCnt}件
                        </span>
                      </div>
                      {detailPoint.note && (
                        <div className="col-span-2 text-slate-600">
                          <span className="text-slate-400">備考:</span> {detailPoint.note}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}

              <div className="grid grid-cols-2 gap-2">
                {onSetAsStation && (
                  <button
                    type="button"
                    onClick={() => {
                      const pt = detailPoint;
                      setDetailPoint(null);
                      onSetAsStation(pt);
                    }}
                    className="min-h-[40px] rounded-lg bg-amber-50 border border-amber-300 text-amber-950 font-bold"
                  >
                    器械点に設定
                  </button>
                )}
                {onSetAsBacksight && (
                  <button
                    type="button"
                    onClick={() => {
                      onSetAsBacksight(detailPoint);
                      setDetailPoint(null);
                      showNotice(`${detailPoint.name} を後視点に設定しました`);
                    }}
                    className="min-h-[40px] rounded-lg bg-amber-50 border border-amber-300 text-amber-950 font-bold"
                  >
                    後視点に設定
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    handleDuplicate(detailPoint);
                    setDetailPoint(null);
                  }}
                  className="min-h-[40px] rounded-lg bg-slate-100 border border-slate-300 text-slate-800 font-bold"
                >
                  点を複写
                </button>
                {onOpenMap && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = detailPoint.id;
                      if (hiddenIdSet.has(id) && onUpdateHiddenPointIds) {
                        onUpdateHiddenPointIds(hiddenPointIds.filter((hid) => hid !== id));
                      }
                      setDetailPoint(null);
                      onOpenMap(id);
                    }}
                    className="min-h-[40px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1"
                  >
                    <MapIcon className="w-4 h-4" />
                    <span>
                      {hiddenIdSet.has(detailPoint.id) ? '表示して図面で確認' : '図面で確認'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: 測点確認 (Route/Polyline Station Table) ==================== */}
      {inspectLine && inspectLineStats && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-xl bg-white shadow-2xl overflow-hidden border border-slate-200 pb-safe">
            <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex items-center justify-between shrink-0">
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  測点確認: {inspectLine.name}
                </div>
                <div className="text-[11px] font-mono text-slate-600">
                  総延長 {fmtDist(inspectLineStats.totalLength)}m
                  {inspectLineStats.area
                    ? ` · 面積 ${fmtArea(inspectLineStats.area.areaM2)}㎡ (${inspectLineStats.area.tsubo.toFixed(2)}坪) · 外周 ${fmtDist(inspectLineStats.area.perimeter)}m`
                    : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectLine(null)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3">
              <table className="w-full text-[11px] font-mono border border-slate-200">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="px-2 py-1.5 text-left">測点</th>
                    <th className="px-2 py-1.5 text-right">単距離</th>
                    <th className="px-2 py-1.5 text-right">追加距離</th>
                    <th className="px-2 py-1.5 text-right">方向角</th>
                    <th className="px-2 py-1.5 text-right">X</th>
                    <th className="px-2 py-1.5 text-right">Y</th>
                    <th className="px-2 py-1.5 text-right">Z</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {inspectLineStats.rows.map((r, i) => (
                    <tr key={`${r.pt.id}_${i}`} className="hover:bg-slate-50">
                      <td className="px-2 py-1.5 font-bold text-slate-900">{r.pt.name}</td>
                      <td className="px-2 py-1.5 text-right">
                        {i === 0 ? '-' : `${fmtDist(r.legDist)}m`}
                      </td>
                      <td className="px-2 py-1.5 text-right font-bold text-[#92400E]">
                        {fmtDist(r.cumDist)}m
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        {r.azRad !== null ? formatDMS(r.azRad) : '-'}
                      </td>
                      <td className="px-2 py-1.5 text-right">{fmtCoord(r.pt.x)}</td>
                      <td className="px-2 py-1.5 text-right">{fmtCoord(r.pt.y)}</td>
                      <td className="px-2 py-1.5 text-right">{fmtHeight(r.pt.z)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL: 取込設定 ==================== */}
      {showImportCfgModal && onUpdateImportSettings && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-sm rounded-t-3xl sm:rounded-xl bg-white shadow-2xl overflow-hidden border border-slate-200 pb-safe">
            <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-bold">取込設定 (SIMA / APA / CSV)</span>
              <button
                type="button"
                onClick={() => setShowImportCfgModal(false)}
                className="p-1 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">座標軸の並び順</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateImportSettings({coordOrder: 'XY'})}
                    className={`min-h-[40px] rounded-lg border font-bold ${
                      importSettings.coordOrder === 'XY'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300'
                    }`}
                  >
                    X (北) → Y (東)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateImportSettings({coordOrder: 'YX'})}
                    className={`min-h-[40px] rounded-lg border font-bold ${
                      importSettings.coordOrder === 'YX'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300'
                    }`}
                  >
                    Y (東) → X (北)
                  </button>
                </div>
              </div>
              <label className="flex items-center justify-between min-h-[38px] font-bold">
                <span>CSV 1行目ヘッダを強制スキップ</span>
                <input
                  type="checkbox"
                  checked={importSettings.skipHeader}
                  onChange={(e) => onUpdateImportSettings({skipHeader: e.target.checked})}
                  className="w-4 h-4 accent-[#CA8A04]"
                />
              </label>
              <label className="flex items-center justify-between min-h-[38px] font-bold">
                <span>既存点をクリアして入替</span>
                <input
                  type="checkbox"
                  checked={importSettings.replaceExisting}
                  onChange={(e) => onUpdateImportSettings({replaceExisting: e.target.checked})}
                  className="w-4 h-4 accent-[#CA8A04]"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">取込時の点種別</label>
                  <select
                    value={importSettings.defaultPointType}
                    onChange={(e) =>
                      onUpdateImportSettings({defaultPointType: e.target.value as PointType})
                    }
                    className="w-full h-10 px-2 rounded-lg border border-slate-300 font-bold"
                  >
                    <option value="control">基準点</option>
                    <option value="stakeout">測設点</option>
                    <option value="measured">観測点</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">座標縮尺倍率</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={importSettings.scaleFactor}
                    onChange={(e) =>
                      onUpdateImportSettings({
                        scaleFactor: parseFloat(e.target.value) || 1.0,
                      })
                    }
                    className="w-full h-10 px-2 rounded-lg border border-slate-300 font-mono font-bold"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowImportCfgModal(false)}
                className="w-full min-h-[42px] rounded-lg bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold text-sm"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}

      {editingStationGroupKey && onEditStationGroup && (() => {
        const targetGrp = stationGroups.find((g) => g.key === editingStationGroupKey);
        if (!targetGrp) return null;
        return (
          <StationRetroactiveEditModal
            group={targetGrp}
            points={job.points}
            coordDecimals={coordDecimals}
            onApply={(params) => {
              onEditStationGroup(params);
              setEditingStationGroupKey(null);
            }}
            onClose={() => setEditingStationGroupKey(null)}
          />
        );
      })()}

      {/* Photo Preview Modal */}
      {previewPhoto && (() => {
        const currentPhoto = job.photos.find((p) => p.id === previewPhoto.id) ?? previewPhoto;
        const currentIndex = job.photos.findIndex((p) => p.id === currentPhoto.id);
        const totalPhotos = job.photos.length;
        const zoomLabels = ['100%', '150%', '200%', '300%'] as const;
        const zoomWidthClasses = [
          'max-w-full max-h-[60dvh] object-contain',
          'w-[150%] max-w-none h-auto',
          'w-[200%] max-w-none h-auto',
          'w-[300%] max-w-none h-auto',
        ] as const;

        const goPrev = () => {
          if (totalPhotos <= 1 || currentIndex < 0) return;
          const prevIdx = (currentIndex - 1 + totalPhotos) % totalPhotos;
          setPreviewZoomStep(0);
          setPreviewPhoto(job.photos[prevIdx]);
        };
        const goNext = () => {
          if (totalPhotos <= 1 || currentIndex < 0) return;
          const nextIdx = (currentIndex + 1) % totalPhotos;
          setPreviewZoomStep(0);
          setPreviewPhoto(job.photos[nextIdx]);
        };
        const downloadPreviewPhoto = () => {
          if (!currentPhoto.dataUrl) return;
          const a = document.createElement('a');
          a.href = currentPhoto.dataUrl;
          a.download = currentPhoto.name;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        };

        return (
          <div
            onClick={() => setPreviewPhoto(null)}
            className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-3 sm:p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-2xl flex flex-col gap-2.5 max-h-[94dvh]"
            >
              {/* Top Toolbar */}
              <div className="flex items-center justify-between gap-2 text-white text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  {totalPhotos > 1 && currentIndex >= 0 && (
                    <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono font-bold shrink-0">
                      {currentIndex + 1} / {totalPhotos}
                    </span>
                  )}
                  <span className="font-mono font-bold truncate">{currentPhoto.name}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={previewZoomStep === 0}
                    onClick={() =>
                      setPreviewZoomStep((z) => (z > 0 ? ((z - 1) as 0 | 1 | 2 | 3) : 0))
                    }
                    aria-label="縮小"
                    className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 flex items-center justify-center"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <span className="min-w-[44px] text-center font-mono font-bold text-[11px]">
                    {zoomLabels[previewZoomStep]}
                  </span>
                  <button
                    type="button"
                    disabled={previewZoomStep === 3}
                    onClick={() =>
                      setPreviewZoomStep((z) => (z < 3 ? ((z + 1) as 0 | 1 | 2 | 3) : 3))
                    }
                    aria-label="拡大"
                    className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 flex items-center justify-center"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  {previewZoomStep > 0 && (
                    <button
                      type="button"
                      onClick={() => setPreviewZoomStep(0)}
                      aria-label="倍率リセット"
                      className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewPhoto(null)}
                    aria-label="プレビューを閉じる"
                    className="h-8 w-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 flex items-center justify-center ml-1"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Image Stage */}
              <div className="relative flex-1 min-h-[200px] max-h-[62dvh] rounded-xl bg-slate-950 border border-slate-800 overflow-auto flex items-center justify-center">
                {currentPhoto.dataUrl ? (
                  <img
                    src={currentPhoto.dataUrl}
                    alt={currentPhoto.name}
                    className={`${zoomWidthClasses[previewZoomStep]} rounded shadow-2xl select-none`}
                  />
                ) : (
                  <div className="py-12 flex flex-col items-center gap-2 text-slate-400">
                    <ImageIcon className="w-10 h-10" />
                    <span className="text-xs">画像データがありません</span>
                  </div>
                )}

                {totalPhotos > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={goPrev}
                      aria-label="前の写真"
                      className="absolute left-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/20 flex items-center justify-center"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={goNext}
                      aria-label="次の写真"
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-black/60 hover:bg-black/80 text-white border border-white/20 flex items-center justify-center"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
              </div>

              {/* Info & Actions */}
              <div className="w-full bg-slate-900/95 border border-slate-700 rounded-xl p-3 space-y-2.5 text-white text-xs shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                  <span className="font-bold truncate">{currentPhoto.name}</span>
                  <span className="text-slate-400 shrink-0">
                    {currentPhoto.createdAt
                      ? `${new Date(currentPhoto.createdAt).toLocaleString('ja-JP')} · `
                      : ''}
                    {currentPhoto.sizeKb} KB
                  </span>
                </div>

                {onUpdatePhoto ? (
                  <div className="flex items-center gap-2">
                    <Link2 className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="text-slate-300 font-bold shrink-0">リンク点:</span>
                    <select
                      value={currentPhoto.pointId ?? ''}
                      onChange={(e) => {
                        const pt = job.points.find((p) => p.id === e.target.value);
                        const updated: JobPhoto = {
                          ...currentPhoto,
                          pointId: pt?.id,
                          pointName: pt?.name,
                        };
                        onUpdatePhoto(updated);
                        setPreviewPhoto(updated);
                      }}
                      className="flex-1 h-8 px-2 rounded bg-slate-800 border border-slate-600 text-white font-mono text-xs"
                    >
                      <option value="">リンクなし</option>
                      {job.points.map((pt) => (
                        <option key={pt.id} value={pt.id}>
                          {pt.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : currentPhoto.pointName ? (
                  <div className="text-[11px] text-amber-300 font-mono">
                    測点リンク: {currentPhoto.pointName}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-2 font-sans">
                  {onUpdatePhoto && currentPhoto.dataUrl && (
                    <button
                      type="button"
                      onClick={() => setEditingPhoto(currentPhoto)}
                      className="flex-1 min-w-[72px] min-h-[38px] rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold flex items-center justify-center gap-1"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>編集</span>
                    </button>
                  )}
                  {currentPhoto.dataUrl && (
                    <button
                      type="button"
                      onClick={downloadPreviewPhoto}
                      className="flex-1 min-w-[72px] min-h-[38px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>保存</span>
                    </button>
                  )}
                  {onDeletePhoto && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextCandidate =
                          totalPhotos > 1
                            ? job.photos[
                                currentIndex + 1 < totalPhotos
                                  ? currentIndex + 1
                                  : Math.max(0, currentIndex - 1)
                              ]
                            : null;
                        onDeletePhoto(currentPhoto.id);
                        setPreviewZoomStep(0);
                        setPreviewPhoto(nextCandidate);
                      }}
                      className="min-h-[38px] px-3 rounded-lg bg-red-600/90 hover:bg-red-500 text-white font-bold flex items-center justify-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>削除</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewPhoto(null)}
                    className="flex-1 min-w-[72px] min-h-[38px] rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-bold"
                  >
                    閉じる
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Photo Annotation Editor Modal */}
      {editingPhoto && onUpdatePhoto && (
        <PhotoEditorModal
          photo={editingPhoto}
          onSave={(updatedDataUrl, sizeKb) => {
            const updated: JobPhoto = {
              ...editingPhoto,
              dataUrl: updatedDataUrl,
              sizeKb,
            };
            onUpdatePhoto(updated);
            setPreviewPhoto(updated);
            setEditingPhoto(null);
          }}
          onClose={() => setEditingPhoto(null)}
        />
      )}
      </div>
    </div>
  );
};
