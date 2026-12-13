/* SA Labs — DHCP-клиент (общий для хостов и роутера) + утилиты сервера.
   Реализует полную последовательность DORA: Discover → Offer → Request → Ack,
   с ретрансляциями, продлением аренды на 50% и истечением срока. */
import {
  DhcpMsg, DhcpPoolCfg, ipNext, ipInRange, pickLease, deepClone, ip2n, prefixFromMask, maskFromPrefix, networkOf,
} from "../core";
import { DeviceCtx } from "./base";

const DISCOVER_RETRIES = 3;
const RETRY_MS = 2000;

export interface DhcpLease {
  ip: string;
  prefix: number;
  gateway?: string;
  dns?: string;
  serverId: string;
  leaseMin: number;
  obtainedAt: number;
  expiresAt: number;
}

export interface DhcpClientOwner {
  id: string;
  hostname: string;
  ctx: DeviceCtx | undefined;
  chaddr(): string;                                   // MAC клиента
  sendUdpBroadcast(udp: { srcPort: number; dstPort: number; dhcp: DhcpMsg }): void;
  applyLease(lease: DhcpLease, iface: string): void;
  leaseLost(): void;
  clientLog(text: string): void;
}

/** DHCP-клиент одного интерфейса */
export class DhcpClient {
  private state: "off" | "discovering" | "requesting" | "bound" = "off";
  private attempts = 0;
  private offer: DhcpMsg | null = null;
  private lease: DhcpLease | null = null;
  private xid = 1;
  private ifaceName = "";
  private owner: DhcpClientOwner;

  constructor(owner: DhcpClientOwner) { this.owner = owner; }

  get bound(): boolean { return this.state === "bound"; }
  get leaseInfo(): DhcpLease | null { return this.lease; }
  get stateName(): string { return this.state; }

  start(iface: string): void {
    this.stop(true);
    if (!this.owner.ctx) return;
    this.ifaceName = iface;
    this.state = "discovering";
    this.attempts = 0;
    this.xid = 1 + Math.floor(this.owner.ctx?.now() / 7) % 65000;
    this.sendDiscover();
  }

  stop(silent = false): void {
    const hadLease = this.lease !== null;
    this.owner.ctx?.removeLocal(`dhcp-c:${this.owner.id}:${this.ifaceName}`);
    this.owner.ctx?.removeLocal(`dhcp-exp:${this.owner.id}:${this.ifaceName}`);
    this.state = "off";
    this.offer = null;
    if (hadLease) {
      this.lease = null;
      if (!silent) this.owner.leaseLost();
    }
  }

  private send(msg: Omit<DhcpMsg, "xid">): void {
    this.owner.sendUdpBroadcast({ srcPort: PORT_DHCP_CLIENT_C, dstPort: PORT_DHCP_SERVER_C, dhcp: { ...msg, xid: this.xid, clientMac: this.owner.chaddr() } });
  }

  private sendDiscover(): void {
    this.attempts += 1;
    this.owner.clientLog(`dhcp: отправлен DISCOVER (попытка ${this.attempts})`);
    this.send({ op: "discover" });
    this.owner.ctx?.scheduleLocal(RETRY_MS, this.owner.id, () => {
      if (this.state !== "discovering") return;
      if (this.attempts >= DISCOVER_RETRIES) {
        this.state = "off";
        this.owner.clientLog("dhcp: нет ответа от DHCP-сервера (нет адреса)");
        this.owner.leaseLost();
        return;
      }
      this.sendDiscover();
    }, `dhcp-c:${this.owner.id}:${this.ifaceName}`);
  }

  private sendRequest(): void {
    const off = this.offer;
    if (!off) return;
    this.send({
      op: "request",
      requestedIp: off.yiaddr,
      serverId: off.serverId,
    });
    // ACK обрабатывается в onDhcp; при отсутствии ACK продление перезапускает discover
  }

  /** входящее сообщение от сервера (udp dstPort 68) */
  onDhcp(d: DhcpMsg, now: number): void {
    if (d.xid !== this.xid) return;
    if (this.state === "discovering" && d.op === "offer") {
      this.offer = d;
      this.state = "requesting";
      this.owner.clientLog(`dhcp: OFFER ${d.yiaddr} от ${d.serverId}`);
      this.owner.ctx?.scheduleLocal(60, this.owner.id, () => {
        if (this.state === "requesting") this.sendRequest();
      }, `dhcp-c:${this.owner.id}:${this.ifaceName}:req`);
      return;
    }
    if (this.state === "requesting" && (d.op === "ack" || d.op === "nak")) {
      if (d.op === "nak") {
        this.state = "discovering";
        this.offer = null;
        this.sendDiscover();
        return;
      }
      this.state = "bound";
      const leaseMin = d.leaseMin ?? 60;
      this.lease = {
        ip: d.yiaddr!,
        prefix: d.prefix ?? 24,
        gateway: d.gateway,
        dns: d.dns,
        serverId: d.serverId || "",
        leaseMin,
        obtainedAt: now,
        expiresAt: now + leaseMin * 60_000,
      };
      this.owner.ctx?.removeLocal(`dhcp-c:${this.owner.id}:${this.ifaceName}`);
      this.owner.clientLog(`dhcp: ACK ${this.lease.ip}/${this.lease.prefix} срок ${leaseMin} мин`);
      this.owner.applyLease(deepClone(this.lease), this.ifaceName);
      // продление на середине срока
      const renewAt = leaseMin * 60_000 / 2;
      this.owner.ctx?.scheduleLocal(renewAt, this.owner.id, () => {
        if (this.state !== "bound") return;
        this.state = "requesting";
        this.offer = { op: "offer", xid: this.xid, yiaddr: this.lease!.ip, serverId: this.lease!.serverId };
        this.sendRequest();
        this.owner.ctx?.scheduleLocal(1500, this.owner.id, () => {
          if (this.state === "requesting") {
            this.state = "discovering";
            this.sendDiscover();
          }
        }, `dhcp-c:${this.owner.id}:${this.ifaceName}`);
      }, `dhcp-c:${this.owner.id}:${this.ifaceName}`);
      // истечение срока
      this.owner.ctx?.scheduleLocal(leaseMin * 60_000, this.owner.id, () => {
        if (this.state === "bound") {
          this.owner.clientLog("dhcp: срок аренды истёк, адрес освобождён");
          this.stop();
        }
      }, `dhcp-exp:${this.owner.id}:${this.ifaceName}`);
    }
  }
}

/* ---------------- Серверная часть: выбор аренды ---------------- */

export interface LeaseEntry { ip: string; mac: string; hostname?: string; expires: number }

export const PORT_DHCP_CLIENT_C = 68;
export const PORT_DHCP_SERVER_C = 67;

/** префикс из маски пула */
export function poolPrefix(pool: DhcpPoolCfg): number {
  return prefixFromMask(pool.mask || "255.255.255.0");
}

/** сеть пула */
export function poolNetwork(pool: DhcpPoolCfg): string {
  return networkOf(pool.network, poolPrefix(pool));
}

/** найти пул, соответствующий сети интерфейса-приёмника (роутер) */
export function poolForNetwork(pools: DhcpPoolCfg[], ifaceNet: string | null): DhcpPoolCfg | null {
  if (!ifaceNet) return null;
  for (const pool of pools) {
    if (poolNetwork(pool) === ifaceNet) return pool;
  }
  return null;
}

/** свободный адрес из пула с учётом занятых */
export function leaseFromPool(pool: DhcpPoolCfg, taken: Set<string>): string | null {
  const start = pool.start || ipNext(pool.network, 100);
  const end = pool.end || ipNext(pool.network, 254);
  return pickLease(start, end, taken);
}

/** найти существующую аренду клиента */
export function existingLease(leases: LeaseEntry[], mac: string): LeaseEntry | undefined {
  return leases.find((l) => l.mac === mac);
}

export function poolInRange(pool: DhcpPoolCfg, ip: string): boolean {
  const start = pool.start || ipNext(pool.network, 100);
  const end = pool.end || ipNext(pool.network, 254);
  return ipInRange(ip, start, end);
}

export function ipInPoolNet(pool: DhcpPoolCfg, ip: string): boolean {
  const m = maskFromPrefix(poolPrefix(pool));
  return ((ip2n(ip) & m) >>> 0) === (ip2n(poolNetwork(pool)) >>> 0);
}

/** подготовка сообщения offer/ack сервера */
export function serverReply(
  pool: DhcpPoolCfg,
  ip: string,
  serverId: string,
  op: "offer" | "ack",
  xid: number,
  clientMac: string,
  hostname?: string,
): DhcpMsg {
  return {
    op, xid, yiaddr: ip, serverId,
    leaseMin: pool.leaseMin ?? 60,
    prefix: poolPrefix(pool) || 24,
    gateway: pool.defaultRouter,
    dns: pool.dnsServer,
    clientMac, hostname,
  };
}
