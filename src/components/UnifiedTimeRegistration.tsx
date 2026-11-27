import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { useOptimizedAuth } from '@/contexts/OptimizedAuthContext';
import { useUnifiedLocation } from '@/hooks/useUnifiedLocation';
import { supabase } from '@/integrations/supabase/client';
import { Clock } from 'lucide-react';
import { UnifiedGPSStatus } from './UnifiedGPSStatus';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { TimeRegistration } from '@/types/timeRegistration';
import { AllowedLocation } from '@/types/index';
import { reverseGeocode } from '@/utils/geocoding';
import { calculateAdjustedTime } from '@/utils/calculateAdjustedTime';
import { TimeRegistrationProgress } from './TimeRegistrationProgress';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AnnouncementNotification } from './AnnouncementNotification';
import { useWorkShiftValidation } from '@/hooks/useWorkShiftValidation';
import { loadOfflineCache, saveOfflineCache, isCacheFresh, ageInDays } from '@/utils/offlineCache';
import { enqueueRegistration, listQueue } from '@/utils/offlineQueue';
import { useOnlineStatus } from '@/hooks/useOnlineStatus';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { Badge } from '@/components/ui/badge';
import { WifiOff, CloudUpload } from 'lucide-react';
import {
  getRegistrationErrorMessage,
  isRecoverableNetworkError,
  logRegistrationAttempt,
} from '@/utils/timeRegistrationReliability';
import { fetchAllowedLocationsForEmployee } from '@/utils/employeeAllowedLocations';
import { mergeTimeRecordLocations } from '@/utils/timeRecordLocations';

const COOLDOWN_MS = 20 * 60 * 1000; // 20 minutos

const REQUEST_TIMEOUT_MS = 20000; // rede móvel em obra é lenta

const withTimeout = async <T,>(operation: PromiseLike<T>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error('Tempo limite de conexão excedido')), timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve(operation), timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

/**
 * Executa a query cancelando-a de facto no timeout. Com `Promise.race` o request
 * seguia a correr: o servidor gravava, o cliente desistia e o ponto entrava duas vezes.
 */
const withAbortTimeout = async <T,>(
  run: (signal: AbortSignal) => PromiseLike<T>,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<T> => {
  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await run(controller.signal);
  } catch (error) {
    if (timedOut) throw new Error('Tempo limite de conexão excedido');
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
};

/** Confirma no servidor se a batida já foi gravada, antes de enfileirar de novo. */
const serverHasAction = async (userId: string, date: string, action: string): Promise<boolean> => {
  try {
    const { data } = await withAbortTimeout(
      (signal) =>
        supabase
          .from('time_records')
          .select('*')
          .eq('user_id', userId)
          .eq('date', date)
          .in('status', ['active', 'approved'])
          .abortSignal(signal)
          .maybeSingle(),
      8000
    );
    return !!(data as any)?.[action];
  } catch {
    return false;
  }
};

// Helper para obter GPS diretamente caso o hook não tenha fornecido
const getCurrentGPS = (): Promise<{ latitude: number; longitude: number; accuracy?: number; timestamp: number } | null> => {
  if (!navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 8000);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 15000 }
    );
  });
};

// Determinar próxima ação baseado no registro do dia
const getNextActionFromRecord = (rec: any | null): 'clock_in' | 'lunch_start' | 'lunch_end' | 'clock_out' | null => {
  if (!rec || !rec.clock_in) return 'clock_in';
  if (!rec.lunch_start) return 'lunch_start';
  if (!rec.lunch_end) return 'lunch_end';
  if (!rec.clock_out) return 'clock_out';
  return null;
};

// Relógio isolado: só ele é redesenhado a cada segundo.
const LiveClock: React.FC = React.memo(() => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="mb-4">
      <div className="text-base text-muted-foreground">{format(now, "EEE, dd MMM yyyy", { locale: ptBR })}</div>
      <div className="text-3xl font-bold tracking-wide mt-1">{format(now, 'HH:mm:ss')}</div>
    </div>
  );
});
LiveClock.displayName = 'LiveClock';

const MemoGPSStatus = React.memo(UnifiedGPSStatus);
const MemoProgress = React.memo(TimeRegistrationProgress);

const UnifiedTimeRegistration: React.FC = () => {
  const [isRegistering, setIsRegistering] = useState(false);
  const [registrationPhase, setRegistrationPhase] = useState<'idle' | 'gps' | 'saving'>('idle');
  const [lastRegistration, setLastRegistration] = useState<TimeRegistration | null>(null);
  const [allowedLocations, setAllowedLocations] = useState<AllowedLocation[]>([]);
  const [loadingLocations, setLoadingLocations] = useState<boolean>(true);
  const [cooldownEndTime, setCooldownEndTime] = useState<number | null>(null);
  const [remainingCooldown, setRemainingCooldown] = useState<number | null>(null);
  const registrationLockRef = useRef(false);
  const { user, profile } = useOptimizedAuth();
  const { toast } = useToast();
  const shiftValidation = useWorkShiftValidation();

  const isRemote = profile?.use_location_tracking === false;

  const online = useOnlineStatus();
  const { pendingCount, syncing, syncNow, refreshCount } = useOfflineSync();

  // Carregar localizações ativas (com fallback offline)
  useEffect(() => {
    const loadAllowed = async () => {
      try {
        setLoadingLocations(true);

        // OFFLINE: ler do cache local
        if (!navigator.onLine) {
          if (profile?.id) {
            const cache = await loadOfflineCache(profile.id);
            if (cache && isCacheFresh(cache)) {
              setAllowedLocations(cache.allowedLocations || []);
            } else {
              setAllowedLocations([]);
              toast({
                title: 'Sem conexão',
                description: cache
                  ? `Cache expirado (${ageInDays(cache)}d). Conecte-se à internet para atualizar as obras permitidas.`
                  : 'Conecte-se à internet ao menos uma vez para baixar as obras permitidas.',
                variant: 'destructive',
              });
            }
          }
          return;
        }

        if (!profile?.id) {
          setAllowedLocations([]);
          return;
        }
        const formatted = await fetchAllowedLocationsForEmployee(profile.id);
        setAllowedLocations(formatted);
        if (formatted.length === 0) {
          toast({
            title: 'Nenhuma obra liberada',
            description: 'Não há obras permitidas para o seu cadastro. Fale com o RH.',
            variant: 'destructive',
          });
        }

        // Persist no cache offline (mantém shift cache existente)
        if (profile?.id) {
          const existing = await loadOfflineCache(profile.id);
          await saveOfflineCache({
            userId: profile.id,
            allowedLocations: formatted,
            shift: existing?.shift || null,
            cachedAt: Date.now(),
          });
        }
      } catch (err) {
        console.error('Erro ao carregar localizações permitidas:', err);
        toast({ title: 'Erro', description: 'Falha ao carregar localizações permitidas.', variant: 'destructive' });
        setAllowedLocations([]);
      } finally {
        setLoadingLocations(false);
      }
    };
    loadAllowed();
  }, [toast, profile?.id, online]);

  // Restaurar cooldown salvo (uma vez).
  useEffect(() => {
    const stored = localStorage.getItem('timeRegistrationCooldown');
    if (!stored) return;
    const end = Number(stored);
    if (!Number.isNaN(end) && end > Date.now()) {
      setCooldownEndTime(end);
      setRemainingCooldown(end - Date.now());
    } else {
      localStorage.removeItem('timeRegistrationCooldown');
    }
  }, []);

  // Contagem só roda quando existe cooldown ativo.
  useEffect(() => {
    if (cooldownEndTime === null) return;
    const tick = () => {
      const left = cooldownEndTime - Date.now();
      if (left <= 0) {
        setCooldownEndTime(null);
        setRemainingCooldown(null);
        localStorage.removeItem('timeRegistrationCooldown');
      } else {
        setRemainingCooldown(left);
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [cooldownEndTime]);

  const formatRemaining = (ms: number) => {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const { location, loading, error, validationResult, canRegister, calibration, validateLocation, calibrateForCurrentLocation, refreshLocation, forceFreshLocation, clearCalibration, gpsQuality, debug } = useUnifiedLocation(allowedLocations, true);

  const fetchLastRegistration = useCallback(async () => {
    if (!profile?.id) return;
    const today = format(new Date(), 'yyyy-MM-dd');
    let serverRecord: TimeRegistration | null = null;
    let serverLoadFailed = false;
    try {
      if (navigator.onLine) {
        const { data, error } = await supabase
          .from('time_records')
          .select('*')
          .eq('user_id', profile.id)
          .eq('date', today)
          .in('status', ['active', 'approved'])
          .maybeSingle();
        if (error) throw error;
        serverRecord = data as TimeRegistration | null;
      }
    } catch (err) {
      serverLoadFailed = true;
      console.error('Erro ao buscar último registro:', err);
    }

    const pending = (await listQueue()).filter((entry) =>
      entry.user_id === profile.id && entry.date === today
    );
    const effective: any = serverRecord
      ? { ...serverRecord, locations: { ...((serverRecord.locations as Record<string, any>) || {}) } }
      : { user_id: profile.id, date: today, status: 'active', locations: {} };

    for (const entry of pending) {
      if (!effective[entry.action]) effective[entry.action] = entry.action_time;
      effective.locations = { ...effective.locations, ...entry.locations };
    }

    setLastRegistration((current) => {
      if (serverLoadFailed && pending.length === 0 && current?.date === today) return current;
      return serverRecord || pending.length > 0 ? effective as TimeRegistration : null;
    });
  }, [profile?.id]);

  useEffect(() => { fetchLastRegistration(); }, [fetchLastRegistration]);

  // Resolve o endereço da rua depois da gravação e atualiza apenas esse texto.
  const resolveAddressInBackground = useCallback(async (
    date: string,
    action: string,
    lat: number,
    lon: number
  ) => {
    if (!profile?.id) return;
    try {
      const geo = await withTimeout(reverseGeocode(lat, lon), 5000);
      const address = geo?.address;
      if (!address) return;

      const { data } = await supabase
        .from('time_records')
        .select('id, locations')
        .eq('user_id', profile.id)
        .eq('date', date)
        .in('status', ['active', 'approved'])
        .maybeSingle();
      if (!data?.id) return;

      const locations = { ...((data.locations as Record<string, any>) || {}) };
      if (!locations[action]) return;
      locations[action] = { ...locations[action], address };

      await supabase.from('time_records').update({ locations }).eq('id', data.id);
    } catch {
      // O endereço é apenas informativo — falhar aqui não afeta o ponto.
    }
  }, [profile?.id]);

  const handleTimeRegistration = async () => {
    if (registrationLockRef.current) return;
    if (!profile) {
      toast({ title: 'Erro', description: 'Perfil não disponível.', variant: 'destructive' });
      return;
    }

    if (cooldownEndTime && cooldownEndTime > Date.now()) {
      toast({ title: 'Aguarde', description: `O próximo registro estará disponível em ${formatRemaining(cooldownEndTime - Date.now())}.` });
      return;
    }

    registrationLockRef.current = true;
    setIsRegistering(true);
    setRegistrationPhase('gps');

    const today = format(new Date(), 'yyyy-MM-dd');
    const now = new Date();

    try {
      logRegistrationAttempt({ stage: 'starting' });

      // Combinar a linha do servidor com batidas pendentes antes de definir a próxima ação.
      let existing: any = lastRegistration?.date === today ? { ...lastRegistration } : null;
      const pendingToday = (await listQueue()).filter((entry) => entry.user_id === profile.id && entry.date === today);
      for (const pending of pendingToday) {
        existing ||= { user_id: profile.id, date: today, status: 'active', locations: {} };
        if (!existing[pending.action]) existing[pending.action] = pending.action_time;
        existing.locations = { ...(existing.locations || {}), ...pending.locations };
      }

      const action = getNextActionFromRecord(existing);
      if (!action) {
        toast({ title: 'Concluído', description: 'Todas as marcações do dia já foram registradas.' });
        return;
      }

      // Coletar localização fresca no momento exato da batida.
      let lat = location?.latitude ?? 0;
      let lon = location?.longitude ?? 0;
      let ts = location ? new Date(location.timestamp) : now;
      let freshValidation = validationResult;

      if (!isRemote) {
        toast({ title: 'Aguarde', description: 'Confirmando localização GPS...', duration: 1500 });
        const fresh = await forceFreshLocation();
        freshValidation = fresh;
        if (fresh.location) {
          lat = fresh.location.latitude;
          lon = fresh.location.longitude;
          ts = new Date(fresh.location.timestamp);
        }
        logRegistrationAttempt({
          stage: 'gps',
          action,
          gpsAccuracy: fresh.gpsAccuracy,
          distance: fresh.distance,
          locationName: fresh.closestLocation?.name,
          message: fresh.message,
        });
        if (!fresh.valid) {
          toast({ title: 'Localização não confirmada', description: fresh.message || 'Sinal GPS instável. Tente novamente.', variant: 'destructive' });
          return;
        }
      } else if (!lat || !lon) {
        const gps = await getCurrentGPS();
        if (gps) { lat = gps.latitude; lon = gps.longitude; ts = new Date(gps.timestamp); }
      }

      setRegistrationPhase('saving');

      // Montar entrada locations[action] — o endereço da rua é resolvido DEPOIS
      // da gravação, para não atrasar a batida.
      let entry: any = {};
      if (isRemote) {
        entry = {
          address: 'Remoto',
          distance: 10,
          latitude: lat || null,
          longitude: lon || null,
          timestamp: ts.toISOString(),
          locationName: 'Remoto',
        };
      } else {
        if (!lat || !lon) { toast({ title: 'Erro', description: 'Localização não disponível. Tente novamente.', variant: 'destructive' }); return; }
        const dist = Math.round(freshValidation?.distance ?? 0);
        entry = {
          address: `Coordenadas: ${lat.toFixed(6)}, ${lon.toFixed(6)}`,
          distance: Number.isFinite(dist) ? dist : 0,
          latitude: lat,
          longitude: lon,
          timestamp: ts.toISOString(),
          locationName: freshValidation?.closestLocation?.name || 'Desconhecido',
          ...(freshValidation?.closestLocation?.id ? { locationId: freshValidation.closestLocation.id } : {}),
          // Aceitamos leituras imprecisas desde que dentro do raio; a precisão fica
          // gravada para o RH auditar a incerteza da batida.
          gpsAccuracy: Number.isFinite(freshValidation?.gpsAccuracy) ? Math.round(freshValidation!.gpsAccuracy!) : null,
        };
      }

      // Construir objeto locations mesclado
      const mergedLocations = mergeTimeRecordLocations(
        existing?.locations as Record<string, any> | undefined,
        action,
        entry
      );

      // Valor do campo de tempo com ajuste automático baseado no turno
      let actionTime = now.toTimeString().split(' ')[0].substring(0, 5);
      
      // Se tem turno definido, aplicar ajuste de horário baseado na tolerância
      if (shiftValidation.hasShift && shiftValidation.shiftSchedule) {
        const schedule = shiftValidation.shiftSchedule;
        const tolerances = shiftValidation.shiftTolerances;
        
        // Determinar qual horário oficial e tolerância usar baseado na ação
        let scheduleTime: string | null = null;
        let tolerance = 15;
        
        if (action === 'clock_in' && schedule.start_time) {
          scheduleTime = schedule.start_time;
          tolerance = tolerances.early_tolerance_minutes;
        } else if (action === 'lunch_start' && schedule.break_start_time) {
          scheduleTime = schedule.break_start_time;
          tolerance = tolerances.break_tolerance_minutes;
        } else if (action === 'lunch_end' && schedule.break_end_time) {
          scheduleTime = schedule.break_end_time;
          tolerance = tolerances.break_tolerance_minutes;
        } else if (action === 'clock_out' && schedule.end_time) {
          scheduleTime = schedule.end_time;
          tolerance = tolerances.late_tolerance_minutes;
        }
        
        // Se há horário oficial, calcular ajuste
        if (scheduleTime) {
          actionTime = calculateAdjustedTime(now, scheduleTime, tolerance);
          console.log(`🕐 Ajuste de horário: ${now.toTimeString().split(' ')[0].substring(0, 5)} → ${actionTime} (oficial: ${scheduleTime}, tolerância: ${tolerance}min)`);
        }
      }

      const labelMap: Record<string, string> = {
        clock_in: 'Entrada',
        lunch_start: 'Início do almoço',
        lunch_end: 'Volta do almoço',
        clock_out: 'Saída',
      };

      const queueLocally = async () => {
        await enqueueRegistration({
          user_id: profile.id,
          date: today,
          action,
          action_time: actionTime,
          locations: { [action]: entry },
        });
        logRegistrationAttempt({
          stage: 'queued',
          action,
          gpsAccuracy: freshValidation?.gpsAccuracy,
          distance: freshValidation?.distance,
          locationName: freshValidation?.closestLocation?.name,
        });
        await refreshCount();
        await fetchLastRegistration();
      };

      let preserved = false;
      if (!navigator.onLine) {
        // OFFLINE: enfileirar localmente — validação de obra já passou contra o cache.
        await queueLocally();
        preserved = true;
        toast({
          title: 'Ponto registrado offline',
          description: `${labelMap[action]} será sincronizada quando houver internet.`,
        });
      } else {
        try {
          if (existing?.id) {
            const updateData: any = { locations: mergedLocations, updated_at: now.toISOString() };
            updateData[action] = actionTime;
            const { error } = await withAbortTimeout((signal) =>
              supabase.from('time_records').update(updateData).eq('id', existing.id).abortSignal(signal)
            );
            if (error) throw error;
          } else {
            const insertData: any = {
              user_id: profile.id,
              date: today,
              status: 'active',
              locations: mergedLocations,
            };
            insertData[action] = actionTime;
            const { error } = await withAbortTimeout((signal) =>
              supabase.from('time_records').insert(insertData).abortSignal(signal)
            );
            if (error) throw error;
          }

          preserved = true;
          logRegistrationAttempt({ stage: 'saved', action, gpsAccuracy: freshValidation?.gpsAccuracy, distance: freshValidation?.distance, locationName: freshValidation?.closestLocation?.name });
          const obraLabel = entry.locationName || freshValidation?.closestLocation?.name;
          toast({
            title: 'Ponto registrado',
            description: obraLabel
              ? `${labelMap[action]} registrada em ${obraLabel}.`
              : `${labelMap[action]} foi enviada com sucesso.`,
          });
          // Completar o endereço da rua em segundo plano, sem travar a tela.
          if (lat && lon) void resolveAddressInBackground(today, action, lat, lon);
          await fetchLastRegistration();
        } catch (saveError) {
          if (!isRecoverableNetworkError(saveError)) throw saveError;

          // O request pode ter chegado ao servidor antes de a ligação cair.
          // Enfileirar sem confirmar duplicaria a batida.
          preserved = true;
          if (await serverHasAction(profile.id, today, action)) {
            logRegistrationAttempt({
              stage: 'saved',
              action,
              gpsAccuracy: freshValidation?.gpsAccuracy,
              distance: freshValidation?.distance,
              locationName: freshValidation?.closestLocation?.name,
            });
            toast({ title: 'Ponto registrado', description: `${labelMap[action]} já estava confirmada no servidor.` });
            if (lat && lon) void resolveAddressInBackground(today, action, lat, lon);
            await fetchLastRegistration();
          } else {
            await queueLocally();
            toast({
              title: 'Ponto guardado no aparelho',
              description: `${labelMap[action]} será enviada automaticamente quando a ligação estabilizar.`,
            });
          }
        }
      }

      if (preserved) {
        const end = Date.now() + COOLDOWN_MS;
        setCooldownEndTime(end);
        setRemainingCooldown(COOLDOWN_MS);
        localStorage.setItem('timeRegistrationCooldown', String(end));
      }
    } catch (e: any) {
      console.error('Falha ao registrar:', e);
      logRegistrationAttempt({ stage: 'failed', errorCode: e?.code, message: e?.message });
      toast({ title: 'Não foi possível registrar', description: getRegistrationErrorMessage(e), variant: 'destructive' });
    } finally {
      registrationLockRef.current = false;
      setIsRegistering(false);
      setRegistrationPhase('idle');
    }
  };

  // O estado prévio do GPS é apenas informativo. A decisão definitiva é feita
  // com uma nova coleta ao tocar, evitando bloquear por uma leitura antiga/instável.
  const buttonDisabled = isRegistering || (cooldownEndTime !== null && cooldownEndTime > Date.now());

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="bg-white shadow-sm border-b border-border px-4 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Clock className="w-6 h-6 text-secondary" />
            <h1 className="text-xl font-bold text-foreground">Registro de Ponto</h1>
          </div>
          <div className="flex items-center gap-2">
            {!online && (
              <Badge variant="destructive" className="gap-1">
                <WifiOff className="w-3 h-3" /> Offline
              </Badge>
            )}
            {pendingCount > 0 && (
              <Badge
                variant="secondary"
                className="gap-1 cursor-pointer"
                onClick={() => online && !syncing && syncNow()}
                title={online ? 'Clique para sincronizar agora' : 'Aguardando internet'}
              >
                <CloudUpload className="w-3 h-3" />
                {syncing ? 'Enviando…' : `${pendingCount} pendente${pendingCount > 1 ? 's' : ''}`}
              </Badge>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {/* Anúncios */}
        {user && <AnnouncementNotification userId={user.id} />}

        {/* Cartão principal - funcionário, relógio, ação */}
        <div className="w-full bg-white/90 rounded-xl shadow-sm px-4 py-4">
          <div className="mb-3">
            <div className="uppercase text-xs text-muted-foreground font-medium">Funcionário</div>
            <div className="text-base font-semibold text-foreground">{profile?.name || user?.email}</div>
          </div>

          {/* Data e hora */}
          <LiveClock />

          <div className="grid grid-cols-2 gap-3 mb-4">
            <Button
              onClick={handleTimeRegistration}
              disabled={buttonDisabled}
              size="lg"
              className="h-16 text-lg font-semibold"
            >
              {registrationPhase === 'gps' ? 'Confirmando GPS…' : registrationPhase === 'saving' ? 'Gravando…' : 'Registrar'}
            </Button>
            <Button
              variant="outline"
              onClick={calibrateForCurrentLocation}
              className="h-16 text-lg"
            >
              Calibrar GPS
            </Button>
          </div>

          {/* Cooldown */}
          {remainingCooldown !== null && (
            <div className="mb-4 text-center text-sm text-muted-foreground">
              Aguarde {formatRemaining(remainingCooldown)} para novo registro
            </div>
          )}

          {/* Status GPS */}
          <MemoGPSStatus
            loading={loading || loadingLocations}
            error={error}
            location={location}
            gpsQuality={gpsQuality}
            validationResult={validationResult}
            canRegister={isRemote ? true : canRegister}
            calibration={calibration}
            validateLocation={validateLocation}
            calibrateForCurrentLocation={calibrateForCurrentLocation}
            refreshLocation={refreshLocation}
            clearCalibration={clearCalibration}
            debug={debug}
            hideDetails={true}
            showCalibrate={false}
            showStatus={false}
          />

          {!isRemote && location && (
            <div className="mt-3 text-xs text-muted-foreground">
              {validationResult?.closestLocation?.name
                ? `${validationResult.closestLocation.name} · ${Math.round(validationResult?.distance ?? 0)} m`
                : `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`}
            </div>
          )}
        </div>

        {/* Timeline dos registos em blocos */}
        <div className="w-full bg-white/90 rounded-xl shadow-sm p-4">
          <MemoProgress timeRecord={lastRegistration as any} />
        </div>
      </div>
    </div>
  );
};

export default UnifiedTimeRegistration;
