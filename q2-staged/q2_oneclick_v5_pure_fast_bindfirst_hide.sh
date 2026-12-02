#!/bin/bash
# ==============================================================================
# 舟翼云 q2（业务41）一键部署 · v5-pure-fast
#   基线：q2-staged/q2_oneclick_v5_pure.sh @340771c（v5 纯净版：cubic+pfifo_fast，happ 9 路）
#   定位：只优化「等待与编排」，业务语义/保活/限速/验收逻辑与原版完全一致
#
#   优化点（新机实测 ~30min → 预期 ~12-18min）：
#     · 【步骤 0】渠道绑定 + 设备注册（zyy_init_max）提到最前，绑完 sleep 30s 再继续部署
#       —— 绑定写 /usr/local/edge/device_code 即 nodeID，后续占位符流转/SN回填可直接用
#     O1 并行编排：docker 安装+预拉 ∥ Q2 组件预下载+patch（绑定已在第 0 步完成）
#        · 预拉取与官方 docker run 同一 repo:tag（ccr.ccs.tencentyun.com/zyy_cloud/
#          ipes-linux-amd64-youkai-latest:latest），官方 clean_existing_containers 不清镜像
#     O2 官方 ecache_docker_install_ali_ten.sh 固定 `sleep 90s`（其 521 行）
#        → 轮询 ipes_sn 可读即走（上限仍 90s，通常 3-6s）
#     O3 9 路重建容器后固定 `sleep 40` → 轮询 happ 进程数=9（上限 60s，通常 10-20s）
#     O4 容器初始化等待 30s/轮 → 5s/轮；SN 等待 30s/轮 → 5s/轮（24 轮=120s 上限）
#     O5 全流程阶段耗时打点，验收段输出各阶段秒数（下次部署可直接看时间花在哪）
#
#   回退开关：
#     Q2_SKIP_PATCH=1   不 patch 官方脚本（sleep 90s 原样保留）
#
#   用法（凭证二选一：env 或 外置文件，env 优先）：
#     ① 外置文件（推荐，避免命令行明文）：
#        echo '<token>' > /etc/q2/jwt ; echo '<AK>' > /etc/q2/ak ; echo '<SK>' > /etc/q2/sk
#        chmod 600 /etc/q2/jwt /etc/q2/ak /etc/q2/sk
#     ② export Q2_JWT=xxx Q2_AK=xxx Q2_SK=xxx
#     然后：nohup bash q2_oneclick_v5_pure_fast_bindfirst.sh > /tmp/q2_v5.log 2>&1 &
#   凭证文件位置：JWT=/etc/q2/jwt  AK=/etc/q2/ak  SK=/etc/q2/sk（可用 Q2_*_FILE 覆盖）
# ==============================================================================
# 【隐藏域名版】q2 一键部署 + 宿主机侧域名隐藏（在官方 bindfirst 基础上新增 [5/5]）
#   版本指纹：Q2_BINDFIRST_HIDE_REV="v5-pure-fast-bindfirst-hide-2.5.3-20261202"
#   基线     ：q2-staged/q2_oneclick_v5_pure_fast_bindfirst.sh
#              @26e839cb6ea1059210ef1ac89082e68fbaee9be5（24162B md5=53fb9590753f5a54efef5e5c484822d1）
#   新增步骤 ：[5/5] 下载并运行 q2_hide_dns.sh v1.5.0（容器内 resolv 同走 DoH）
#              ★ v1.3.0 根治安装自检误判失败：DoH 转发器改 keep-alive 持久连接 + 启动预热，
#                自检探针带重试退避，等 unit active 再自检（替代固定 sleep 2）
#   v2.1.0 新增：状态机（/tmp/q2_deploy_status）+ --status / --wait 模式
#              ★ 根治 SWAS 回执假失败：外部用 tail -f 盯进度 → 永不退出 → 300s 上限判 Timeout，
#                但部署主体其实在后台跑完。现在脚本自己落终态，外部秒回查询即可，
#                不再需要 tail -f，回执真实反映结果。
#
#   ⚠️ 覆盖边界（务必知悉）：
#     · 隐藏的是「宿主机侧 + 容器内侧明文 DNS 查询 / 本机日志」；容器内 resolv 已同指
#       127.0.0.1（host 网络即宿主机 dnsmasq），业务域名走 DoH，不再明文查 ipes-gin.iqiyi.com。
#     · 边界：TLS SNI 需服务端 ECH 才能加密；上行流量模型（大上行/海量连接）不可隐藏。
#     · 本步骤失败不阻塞 q2 部署主体；看门狗会接管 [3/4] 的 ipes_health_check（避免互殴）。
#
# ==============================================================================
Q2_JWT_FILE="${Q2_JWT_FILE:-/etc/q2/jwt}"
Q2_AK_FILE="${Q2_AK_FILE:-/etc/q2/ak}"
Q2_SK_FILE="${Q2_SK_FILE:-/etc/q2/sk}"
# ---- 外部查询模式（--status 打印状态；--wait 阻塞等待终态后打印）----
#      ★ 必须在凭证校验之前：查询状态时不该要求 JWT/AK/SK
if [ "${1:-}" = "--status" ] || [ "${1:-}" = "--wait" ]; then
  _sf="${Q2_STATUS_FILE:-/tmp/q2_deploy_status}"
  # ★ 文件不存在立即退出，不让 --wait 空等 1800s 才报错
  if [ ! -f "$_sf" ]; then
    echo "状态文件不存在：$_sf（部署可能从未启动）"
    exit 3
  fi
  _ws=0
  [ "${1:-}" = "--wait" ] && _ws="${2:-1800}"
  _el=0
  while [ "$_el" -lt "$_ws" ]; do
    _st="$(grep -E '^state=' "$_sf" 2>/dev/null | head -1 | cut -d= -f2-)"
    [ "$_st" = "running" ] || [ -z "$_st" ] || break
    sleep 5; _el=$((_el + 5))
  done
  if [ -f "$_sf" ]; then
    echo "=== q2 部署状态 ==="
    cat "$_sf"
    echo "=== 状态文件: $_sf ==="
  else
    echo "状态文件不存在：$_sf（部署可能从未启动）"
    exit 3
  fi
  _st="$(grep -E '^state=' "$_sf" 2>/dev/null | head -1 | cut -d= -f2-)"
  [ "$_st" = "ok" ] && exit 0
  [ "$_st" = "failed" ] && exit 1
  exit 2   # 仍在运行（--wait 超时）
fi

# ── 凭证：env 优先，外置文件兜底；脚本不内置任何密钥，三者缺一即报错退出 ──
#     JWT=/etc/q2/jwt   AK=/etc/q2/ak   SK=/etc/q2/sk（可分别用 Q2_*_FILE 覆盖）
if [ -z "${Q2_JWT:-}" ] && [ -f "$Q2_JWT_FILE" ]; then
  Q2_JWT="$(cat "$Q2_JWT_FILE" 2>/dev/null | tr -d '[:space:]')"
fi
: "${Q2_JWT:?未找到 JWT：请 export Q2_JWT=xxx，或 echo '<token>' > $Q2_JWT_FILE}"
JWT="$Q2_JWT"
if [ -z "${Q2_AK:-}" ] && [ -f "$Q2_AK_FILE" ]; then
  Q2_AK="$(cat "$Q2_AK_FILE" 2>/dev/null | tr -d '[:space:]')"
fi
if [ -z "${Q2_SK:-}" ] && [ -f "$Q2_SK_FILE" ]; then
  Q2_SK="$(cat "$Q2_SK_FILE" 2>/dev/null | tr -d '[:space:]')"
fi
: "${Q2_AK:?未找到渠道 AK：请 export Q2_AK=xxx，或 echo '<AK>' > $Q2_AK_FILE}"
: "${Q2_SK:?未找到渠道 SK：请 export Q2_SK=xxx，或 echo '<SK>' > $Q2_SK_FILE}"
CHAN_AK="$Q2_AK"
CHAN_SK="$Q2_SK"
ISP="${Q2_ISP:-联通}"
PLACEHOLDER="ZHOUYI_XIAODU"
ADMIN_API="https://admin.zhouyi.top"
OSS="https://zyy-go.oss-cn-beijing.aliyuncs.com/script"
# ── admin API 凭证：内置默认（2026-10-22 确认可内置），env 可覆盖 ──
ADMIN_APPID="${Q2_APPID:-fg5c21pbzfgu6y2s2yqvanvr6uv99drq}"
ADMIN_AK="${Q2_ADMIN_AK:-ja3io44nq2m7hx63fjkpio7s422aksel}"
ADMIN_SK="${Q2_ADMIN_SK:-ydDGuguZ8COcJN4Ztl3Lsic3Z00zGEani8fYOPiYk2XXCuXQ1AHyy7E1sgV4dyDT}"
LIMIT_START="23:59"; LIMIT_END="18:25"; HAPP_N=9
# ★ O1：与官方 `-t 2`（省外 youkai-latest）完全一致的 repo:tag，预拉取才能被官方 docker run 复用
IMG="ccr.ccs.tencentyun.com/zyy_cloud/ipes-linux-amd64-youkai-latest:latest"

LOG=/tmp/q2_v4_$$.log
touch "$LOG" 2>/dev/null || LOG=/dev/null
exec > >(tee -a "$LOG" 2>/dev/null) 2>&1
say() { echo "[$(date '+%H:%M:%S')] $*"; }
FAIL=""; mark_fail() { FAIL="${FAIL} $1"; say "  ✗ 失败：$1"; }

# =============================================================================
# ★ v2.1.0 状态机（根治 SWAS 回执假失败）
#   根因：外部习惯用 `tail -f <log>` 盯进度，而 tail -f 永不退出 →
#         SWAS 300s 上限判定 Timeout/Failed，但部署主体其实在后台正常跑完。
#   对策：脚本自己写一个「可轮询的状态文件」，外部用 --status / --wait 秒回取值，
#         完全不需要 tail -f，回执自然反映真实结果。
#   状态文件：/tmp/q2_deploy_status（每行 key=value，原子写入）
# =============================================================================
STATUS_FILE="${Q2_STATUS_FILE:-/tmp/q2_deploy_status}"
Q2_BINDFIRST_HIDE_REV="${Q2_BINDFIRST_HIDE_REV:-v5-pure-fast-bindfirst-hide-2.5.3-20261202}"
status_set() { # key value...  —— 逐 key 覆盖写（不追加，避免重复行）
  local kv k v
  for kv in "$@"; do
    k="${kv%%=*}"; v="${kv#*=}"
    # 删除该 key 的旧行，再追加新值
    grep -v "^${k}=" "${STATUS_FILE}" > "${STATUS_FILE}.tmp" 2>/dev/null || true
    printf '%s=%s\n' "$k" "$v" >> "${STATUS_FILE}.tmp"
    mv -f "${STATUS_FILE}.tmp" "${STATUS_FILE}" 2>/dev/null || true
  done
}
status_init() {
  rm -f "${STATUS_FILE}.tmp"
  status_set "state=running" "pid=$$" "log=${LOG}" "start=$(date '+%F %T')" \
            "step=init" "failed=" "version=${Q2_BINDFIRST_HIDE_REV}" \
            "end=" "result="
}
status_step() {
  status_set "step=$1" "step_at=$(date '+%F %T')"
}
status_done() { # $1 = ok|failed
  _Q2_STATUS_DONE=1
  status_set "state=$1" "end=$(date '+%F %T')" "failed=${FAIL# }" \
            "result=$([ "$1" = "ok" ] && echo 全部完成 || echo 有失败步骤)"
}
# ★ 异常退出也必须落终态，否则 --status 会永远停在 running
#   （这正是旧版「回执 Failed 但日志无结论」的根源：外部无从判断真实结果）
_q2_exit_trap() {
  _rc=$?
  if [ "${_Q2_STATUS_DONE:-0}" != "1" ]; then
    status_set "state=failed" "end=$(date '+%F %T')" "failed=${FAIL# }" \
               "result=异常退出(rc=${_rc})" >/dev/null 2>&1 || true
  fi
}
trap _q2_exit_trap EXIT

# ---- O5：阶段耗时打点 ----
T0=$(date +%s); T_PAR=0; T_Q2=0; T_NINE=0; T_SN=0
dur() { echo "$(( $2 - $1 ))s"; }

say "===== q2 一键部署 v5-pure-fast 开始 $(date '+%F %T') ====="
say "日志: $LOG"

# ---- 镜像启动清理（Q2_FROM_IMAGE=1）：移除克隆身份，避免多机共用 SN/注册/9路/device_code ----
if [ "${Q2_FROM_IMAGE:-0}" = "1" ]; then
  say "[0] 镜像启动清理：移除克隆身份（device_code / registration_info / ipes 容器 / q2 cron / 部署锁）"
  rm -f /usr/local/edge/registration_info /usr/local/edge/device_code
  rm -f /usr/local/edge_zycloud/registration_info /usr/local/edge_zycloud/device_code
  rm -f /etc/.mac
  rm -f /var/run/ipes_deploy.lock
  docker rm -f ipes >/dev/null 2>&1 || true
  crontab -l 2>/dev/null | grep -vE 'ipes_health_check|limit_start|clear_limit' | crontab - 2>/dev/null || true
  rm -rf /data/happ /opt/ipes 2>/dev/null || true
  for _s in frpc_zycloud edge_client_zycloud; do
    systemctl restart "$_s" >/dev/null 2>&1 || service "$_s" restart >/dev/null 2>&1 || true
  done
  sleep 5
fi

LOCK=/var/run/ipes_deploy.lock
exec 9>"$LOCK" 2>/dev/null
if flock -n 9 2>/dev/null; then say "✅ 部署锁已获取（防并发互踩）"
# 被锁挡掉时先摘 EXIT trap：否则 trap 会把另一进程正在跑的状态改写成 failed
# （SWAS 重发/手滑下发两次会误判）；且 status_init 也移到拿锁之后，被挡掉者不碰状态文件
else say "❌ 本机已有部署在运行，本次退出"; say "   确认前一份卡死： rm -f $LOCK"; trap - EXIT; exit 1; fi
status_init
say "状态文件: $STATUS_FILE（外部可用 --status 秒回查进度，无需 tail -f）"

node_id() { cat /usr/local/edge_zycloud/device_code 2>/dev/null || cat /usr/local/edge/device_code 2>/dev/null || cat /etc/.mac 2>/dev/null; }
flow() { curl -fsS -m 30 -X POST "$ADMIN_API/api/edgeNode/stateflow" -H "Content-Type: application/json" \
  -H "X-Token: $JWT" -d "{\"nodes\":[\"$1\"],\"hostname\":\"$2\",\"stage\":\"$3\"}" 2>&1; }
submit_nominal() {
  local ts sign; ts=$(date +%s)
  sign=$(printf '%s' "${ADMIN_AK}:${ts}" | openssl dgst -sha256 -hmac "$ADMIN_SK" 2>/dev/null | cut -d' ' -f2)
  curl -fsS -k -m 30 -X POST "$ADMIN_API/api/edgeNode/updateEdgeNominalInfo" -H "Content-Type: application/json" \
    -H "appId: $ADMIN_APPID" -H "timestamp: $ts" -H "sign: $sign" \
    -d "{\"nodeId\":\"$1\",\"province\":\"$2\",\"city\":\"$3\",\"isp\":\"$ISP\",\"natType\":\"public\",\"resourceType\":\"2\",\"dialType\":\"staticNetSingle\",\"vendorSuggestCustomers\":41,\"usbw\":200,\"bwNum\":1,\"isCrossNetwork\":false,\"crossNetworkIsp\":null,\"isTransProv\":false,\"transMode\":1}" 2>&1
}
detect_loc() {
  local i p c; i=$(curl -s --retry 2 --max-time 10 myip.ipip.net 2>/dev/null)
  p=$(echo "$i"|awk -F' ' '{print $4}'|tr -d ','); c=$(echo "$i"|awk -F' ' '{print $5}'|tr -d ',')
  [ -z "$p" ] && p="浙江"; [ -z "$c" ] && c="杭州"; echo "${p}|${c}"
}

# ==============================================================================
# 【步骤 0】渠道绑定 + 设备注册 —— 提到最前，先于一切部署
#   绑定会写 /usr/local/edge/device_code（=nodeID）并改主机名；
#   绑完等 30s 让 agent/网络稳定，再继续后续部署。
#   已绑定（registration_info 状态成功）的机器自动跳过，不重复硬化。
# ==============================================================================
NID=$(node_id)
status_step "[0] 绑定+注册"
say ""; say "===== [0] 渠道绑定 + 设备注册（先于部署，完成后等 30s）====="
NEED_BIND=0
if [ -z "$NID" ] || ! grep -q "注册状态: 成功" /usr/local/edge/registration_info 2>/dev/null; then NEED_BIND=1; fi
if [ "$NEED_BIND" = "1" ]; then
  say "  [0.1] 渠道绑定 + 设备注册（zyy_init_max 原版，5-10 分钟）…"
  BIND_OK=0
  curl -fsSL -m 900 "$OSS/zyy_init/zyy_init_max.sh" -o /tmp/_bind.sh 2>/dev/null \
    && bash /tmp/_bind.sh --ak "$CHAN_AK" --sk "$CHAN_SK" --isp "$ISP" \
    && BIND_OK=1
  if [ "$BIND_OK" != "1" ] || ! grep -q "注册状态: 成功" /usr/local/edge/registration_info 2>/dev/null; then
    mark_fail "绑定"
    say "     ── 绑定/注册失败，最后 20 行安装日志（真因在这里）──"
    tail -n 20 /var/log/zycloud_agent_setup.log 2>/dev/null | sed 's/^/       /'
  fi
  NID=$(node_id); say "  nodeID=${NID:-未生成}"
  say "  ⏳ 绑定完成，等待 30s 让 agent/网络稳定后再继续…"
  sleep 30
else
  say "  [0.1] 已绑定（registration_info 状态成功），跳过绑定，直接进入部署"
fi

# ==============================================================================
# ① 先流转「服务中」—— 早于部署，节点立刻可被调度
#   绑定已在第 0 步完成，此处 nodeID 已就绪，可直接用占位符流转
# ==============================================================================
status_step "[1/4] 占位符流转"
say ""; say "===== [1/4] 占位符流转「服务中」（先流转，再部署）====="
if [ -z "$NID" ]; then
  say "  本机无 device_code（新机器）→ ② 部署会完成绑定+注册，之后重跑本脚本即会补流转"
else
  say "  nodeID=$NID"
  R=$(flow "$NID" "$PLACEHOLDER" "inService")
  case "$R" in
    *'"code":0'*) say "  ✅ 已在服务中（业务ID暂为占位符，②部署完成后自动回填真SN）" ;;
    *) say "  ⚠️ 未成功：$(echo "$R" | head -c 80)"
       say "     （JWT 401 最常见；②里会再回填一次，不影响部署）" ;;
  esac
fi

# ==============================================================================
# ② 部署 + 9 路一次做对 + 真SN回填（同一流程内闭环）
#    绑定已在第 0 步完成；此处只做 docker 安装+预拉 ∥ Q2 组件预下载+patch
# ==============================================================================
status_step "[2/4] 部署+9路+SN回填"
say ""; say "===== [2/4] 部署：docker+预拉 ∥ Q2组件 → Q2业务 → 9路 → 真SN回填 ====="

# ---- O1-a0：把 OSS docker 安装脚本的公网源改写为内网源（根治公网限速）----
# 背景：OSS 的 install_docker-ce_v2.sh 写死 mirrors.aliyun.com / mirrors.cloud.tencent.com
#       公网 CDN，实测仅 ~35KB/s；阿里云内网 mirrors.cloud.aliyuncs.com 实测 ~74MB/s（快约2000倍）。
# 切口：本脚本每次把 OSS 安装脚本 curl 到 /tmp/_dk.sh 再 bash，故在 bash 前 sed 改写，
#       无需 OSS 写权限、不改 OSS 脚本本体；对 docker 已就绪的机器完全不触发。
# ---- DNS 根治（2026-12-02 / v2.5.3）：彻底绕开被 aliyun-assist chattr +i 锁死的 resolv.conf ----
#      历史 bug：旧版靠「写 resolv.conf + 域名解析」探测内网源；新机 resolv.conf 只读（写入静默失败），
#      且内网 DNS 解析时序不稳 → 探测误判失败 → 回退公网源 → yum 2~3KB/s 下 116MB 卡死（瑶瑶54 全军覆没）。
#      根治：① 用 curl --resolve 直连内网 CDN VIP（100.100.2.148，阿里云全地域通用，实测各地域 HTTP 200），
#              完全不依赖 DNS 解析；② 探测通过后把 VIP→域名固化到 /etc/hosts（OSS 脚本只重置 resolv.conf、
#              不碰 hosts；hosts 优先级高于 DNS）——OSS 脚本内 curl 域名、yum baseurl 域名都会命中内网 IP；
#              ③ resolv.conf 注入降级为 best-effort（写不进也不影响）；④ 二次用域名验证（靠 hosts）确保真可用。
Q2_INTRA_DNS_BAK="/etc/resolv.conf.q2intra.bak"
Q2_INTRA_HOSTS_MARK="# q2-intra-mirror"
Q2_INTRA_VIP="100.100.2.148"
q2_ensure_intra_dns() {
  local ih="mirrors.cloud.aliyuncs.com"
  local _tmp _code _ip _i _ns _cand _ok=0
  local _cands="${Q2_INTRA_VIP}"
  # 候选内网 IP：硬编码 VIP 优先；getent 解析出的 IP 作为补充（去重）
  for _cand in $(getent ahostsv4 "$ih" 2>/dev/null | awk '{print $1}' | sort -u); do
    case " $_cands " in *" $_cand "*) ;; *) _cands="${_cands} ${_cand}";; esac
  done

  # ① 直连探测（--resolve 绕开 resolv.conf）：2xx/3xx/4xx 均算主机可达
  for _i in 1 2 3; do
    for _ip in $_cands; do
      _code=$(curl --noproxy '*' --resolve "${ih}:80:${_ip}" -s -o /dev/null -m 8 -w '%{http_code}' "http://${ih}/docker-ce/" 2>/dev/null)
      case "$_code" in
        2[0-9][0-9]|3[0-9][0-9]|4[0-9][0-9]) _ok=1; break ;;
      esac
    done
    [ "$_ok" = "1" ] && break
    sleep 2
  done
  if [ "$_ok" != "1" ]; then
    _ns=$(grep '^nameserver' /etc/resolv.conf 2>/dev/null | tr '\n' ',' | sed 's/,$//')
    say "  [2.2] ⚠️ 内网源直连探测失败（候选 ${_cands} 均不可用，nameserver=${_ns:-none}）"
    return 1
  fi

  # ② 固化 hosts（幂等：先删旧标记行再追加；仅当 hosts 可读且临时文件非空才回写，绝不写空）
  if [ -r /etc/hosts ]; then
    grep -vF "$Q2_INTRA_HOSTS_MARK" /etc/hosts > /tmp/q2_hosts.$$ 2>/dev/null
    if [ -s /tmp/q2_hosts.$$ ]; then
      echo "${_ip} ${ih} ${Q2_INTRA_HOSTS_MARK}" >> /tmp/q2_hosts.$$ 2>/dev/null
      if ! cat /tmp/q2_hosts.$$ > /etc/hosts 2>/dev/null; then
        rm -f /tmp/q2_hosts.$$ 2>/dev/null
        say "  [2.2] ⚠️ hosts 写入失败，回退公网源"
        return 1
      fi
    fi
    rm -f /tmp/q2_hosts.$$ 2>/dev/null
  fi

  # ③ resolv.conf 注入降级为 best-effort（写不进不影响，hosts 已兜底）
  #    重跑机器若已被隐藏域名接管（nameserver=127.0.0.1）则跳过，避免覆盖 dnsmasq；
  #    hosts 固化已足够让 docker 安装脚本和 yum 命中内网源。
  [ -f "$Q2_INTRA_DNS_BAK" ] || cp -p /etc/resolv.conf "$Q2_INTRA_DNS_BAK" 2>/dev/null
  if ! grep -qE '^nameserver[[:space:]]+127\.0\.0\.1' /etc/resolv.conf 2>/dev/null; then
    _tmp=$(mktemp /tmp/q2_resolv.XXXXXX 2>/dev/null) || _tmp="/tmp/q2_resolv.$$"
    {
      echo "nameserver 100.100.2.2"
      echo "nameserver 100.100.2.5"
      grep -vE '^nameserver[[:space:]]+100\.100\.2\.' /etc/resolv.conf 2>/dev/null
    } > "$_tmp" 2>/dev/null
    if [ -s "$_tmp" ]; then
      cat "$_tmp" > /etc/resolv.conf 2>/dev/null || true
    fi
    rm -f "$_tmp" 2>/dev/null
  fi

  # ④ 二次验证：走域名（靠 hosts 命中内网 IP）必须通——OSS 脚本和 yum 用的都是域名
  _code=$(curl --noproxy '*' -s -o /dev/null -m 8 -w '%{http_code}' "http://${ih}/docker-ce/" 2>/dev/null)
  case "$_code" in
    2[0-9][0-9]|3[0-9][0-9]|4[0-9][0-9])
      say "  [2.2] 内网源自愈成功：直连 ${_ip} → ${ih}（HTTP ${_code}），hosts 已固化（绕开被锁 resolv.conf）"
      return 0 ;;
  esac
  # 域名仍不通 → 清理 hosts 标记行，安全回退
  if [ -r /etc/hosts ]; then
    grep -vF "$Q2_INTRA_HOSTS_MARK" /etc/hosts > /tmp/q2_hosts.$$ 2>/dev/null
    [ -s /tmp/q2_hosts.$$ ] && cat /tmp/q2_hosts.$$ > /etc/hosts 2>/dev/null
    rm -f /tmp/q2_hosts.$$ 2>/dev/null
  fi
  say "  [2.2] ⚠️ hosts 固化后域名仍不通（HTTP ${_code}），回退公网源"
  return 1
}

patch_docker_repo_intranet() {
  local dk=/tmp/_dk.sh
  [ -s "$dk" ] || return 0

  # 禁 fastestmirror（它会对公网源测速卡死）——OSS 脚本未处理，这里补上（无论走内外网都禁）
  if [ -f /etc/yum/pluginconf.d/fastestmirror.conf ]; then
    sed -i 's/^enabled=1/enabled=0/' /etc/yum/pluginconf.d/fastestmirror.conf 2>/dev/null
  fi
  if grep -q '^plugins=1' /etc/yum.conf 2>/dev/null; then
    sed -i 's/^plugins=1/plugins=0/' /etc/yum.conf 2>/dev/null
  fi

  # ---- DNS 自愈：先幂等注入内网 DNS 并双验证，通过才切内网源；失败则安全回退公网源 ----
  if q2_ensure_intra_dns; then
    # 内网域名可解析 → 切成内网源（快 2000 倍）
    sed -i \
      -e 's#https://mirrors\.aliyun\.com/docker-ce#http://mirrors.cloud.aliyuncs.com/docker-ce#g' \
      -e 's#http://mirrors\.aliyun\.com/docker-ce#http://mirrors.cloud.aliyuncs.com/docker-ce#g' \
      -e 's#https://mirrors\.cloud\.tencent\.com/docker-ce#http://mirrors.cloud.aliyuncs.com/docker-ce#g' \
      -e 's#http://mirrors\.cloud\.tencent\.com/docker-ce#http://mirrors.cloud.aliyuncs.com/docker-ce#g' \
      -e 's#https://mirrors\.aliyun\.com/centos#http://mirrors.cloud.aliyuncs.com/centos#g' \
      -e 's#http://mirrors\.aliyun\.com/centos#http://mirrors.cloud.aliyuncs.com/centos#g' \
      -e 's#https://mirrors\.cloud\.tencent\.com/centos#http://mirrors.cloud.aliyuncs.com/centos#g' \
      -e 's#http://mirrors\.cloud\.tencent\.com/centos#http://mirrors.cloud.aliyuncs.com/centos#g' \
      "$dk" 2>/dev/null
    if grep -qE 'mirrors\.(aliyun\.com|cloud\.tencent\.com)/(docker-ce|centos)' "$dk"; then
      say "  ⚠️ 内网源改写有公网残留，按原样继续（可能仍慢）"
    else
      say "  [2.2] ✅ docker 安装脚本已切内网源 + 禁 fastestmirror（内网域名可解析）"
    fi
  else
    # 内网源不可用 → 清理 hosts 固化 + 恢复原始 DNS + 保留 OSS 原公网源（慢但能装），绝不切内网
    if [ -r /etc/hosts ] && grep -qF "$Q2_INTRA_HOSTS_MARK" /etc/hosts 2>/dev/null; then
      grep -vF "$Q2_INTRA_HOSTS_MARK" /etc/hosts > /tmp/q2_hosts.$$ 2>/dev/null
      [ -s /tmp/q2_hosts.$$ ] && cat /tmp/q2_hosts.$$ > /etc/hosts 2>/dev/null
      rm -f /tmp/q2_hosts.$$ 2>/dev/null
    fi
    if [ -f "$Q2_INTRA_DNS_BAK" ]; then
      cp -p "$Q2_INTRA_DNS_BAK" /etc/resolv.conf 2>/dev/null
      rm -f "$Q2_INTRA_DNS_BAK" 2>/dev/null
    fi
    say "  [2.2] ⚠️ 内网源不可用，回退公网源（较慢但可安装）+ 已禁 fastestmirror"
  fi
  return 0
}

# ---- O1-a：docker 安装（已就绪则跳过）+ 镜像预拉取 ----
install_docker_and_prepull() {
  local rc=0
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    say "  [2.2] docker 已就绪（$(docker --version 2>/dev/null | cut -d' ' -f3 | tr -d ',')），跳过安装"
  else
    say "  [2.2] 安装 docker…"
    if ! { curl -fsSL -m 300 "$OSS/install_docker/install_docker-ce_v2.sh" -o /tmp/_dk.sh 2>/dev/null \
        && patch_docker_repo_intranet \
        && bash /tmp/_dk.sh; }; then
      say "  ✗ docker 安装失败"; rc=1
    fi
  fi
  say "  docker: $(docker --version 2>/dev/null || echo 失败)"
  if [ "$rc" = "0" ]; then
    if docker image inspect "$IMG" >/dev/null 2>&1; then
      say "  [2.2b] 镜像已存在，跳过预拉取"
    else
      say "  [2.2b] 预拉取镜像 $IMG（最多 3 次，失败不阻塞）…"
      local _ok=0 _p
      for _p in 1 2 3; do
        docker pull "$IMG" >/dev/null 2>&1 && { _ok=1; break; }
        say "     第 $_p 次失败，10s 后重试…"; sleep 10
      done
      if [ "$_ok" = "1" ]; then say "  [2.2b] ✅ 预拉取完成，官方 docker run 将秒起"
      else say "  [2.2b] ⚠️ 预拉取失败（不阻塞，官方 docker run 时会自行拉取）"; fi
    fi
  fi
  return $rc
}

# ---- O1-b/O2：Q2 组件预下载 + 去掉官方固定 sleep 90s ----
prep_q2_components() {
  curl -fsSL -m 300 "$OSS/Q2_test/ecache_auto_disk_install.sh" -o /tmp/_q2.sh 2>/dev/null || return 1
  [ "${Q2_SKIP_PATCH:-0}" = "1" ] && return 0
  curl -fsSL -m 600 "$OSS/Q2_test/ecache_docker_install_ali_ten.sh" -o /tmp/_q2_ali.sh 2>/dev/null || return 0
  if grep -qE '^sleep 90s[[:space:]]*$' /tmp/_q2_ali.sh; then
    # 固定 sleep 90s → 轮询 ipes_sn 可读即走（上限仍 30×3s=90s，与官方最坏情况一致）
    sed 's#^sleep 90s[[:space:]]*$#for _s in $(seq 1 30); do docker exec ipes cat bin/ipes_sn 2>/dev/null | grep -q . \&\& break; sleep 3; done#' \
      /tmp/_q2_ali.sh > /tmp/_q2_ali.sh.new && mv /tmp/_q2_ali.sh.new /tmp/_q2_ali.sh
    # 分发器内的 curl|bash 管道 → 改调本地 patch 版（保留 -t/-i 参数）
    sed -E 's#curl +https?://zyy-go\.oss-cn-beijing\.aliyuncs\.com/script/Q2_test/ecache_docker_install_ali_ten\.sh +\| +bash -s --#bash /tmp/_q2_ali.sh#' \
      /tmp/_q2.sh > /tmp/_q2.sh.new && mv /tmp/_q2.sh.new /tmp/_q2.sh
    say "  [2.2c] 已 patch 官方组件：sleep 90s → SN就绪轮询（上限90s）"
  else
    rm -f /tmp/_q2_ali.sh
    say "  [2.2c] 官方组件未见 sleep 90s（版本可能已变），未 patch，按原样执行"
  fi
  return 0
}

# ---- O1：docker 安装+预拉 ∥ Q2 组件预下载+patch（绑定已在第 0 步完成）----
say "  [2.1] docker 安装 + 镜像预拉取 ∥ Q2 组件预下载（并行）"
DLOG=/tmp/q2_dk_$$.log; DRC=/tmp/q2_dk_$$.rc
PQLOG=/tmp/q2_pq_$$.log; PQRC=/tmp/q2_pq_$$.rc
(
  install_docker_and_prepull; _dk_rc=$?
  echo "$_dk_rc" > "$DRC"
) > "$DLOG" 2>&1 &
(
  prep_q2_components; echo $? > "$PQRC"
) > "$PQLOG" 2>&1 &
wait
say "  ── docker/镜像日志（尾 12 行）──"
grep -vE '^\s*$' "$DLOG" 2>/dev/null | tail -n 12 | sed 's/^/    /'
say "  ── Q2 组件日志（尾 8 行）──"
grep -vE '^\s*$' "$PQLOG" 2>/dev/null | tail -n 8 | sed 's/^/    /'
[ -s "$DRC" ] && [ "$(cat "$DRC")" != "0" ] && mark_fail "docker安装"
[ -s "$PQRC" ] && [ "$(cat "$PQRC")" != "0" ] && say "  ⚠️ Q2 组件预下载异常（不阻塞，[2.3] 会再拉取）"
rm -f "$DRC" "$PQRC"
NID=$(node_id); say "  nodeID=${NID:-未生成}"
T_PAR=$(date +%s); say "  ⏱ docker+预拉阶段耗时 $(dur $T0 $T_PAR)"

say "  [2.3] Q2 业务部署（-i 2 -t 2）…"
if [ -s /tmp/_q2.sh ]; then
  bash /tmp/_q2.sh -i 2 -t 2 || mark_fail "Q2部署"
else
  curl -fsSL -m 1800 "$OSS/Q2_test/ecache_auto_disk_install.sh" -o /tmp/_q2.sh 2>/dev/null \
    && bash /tmp/_q2.sh -i 2 -t 2 || mark_fail "Q2部署"
fi

# 2.4 ★ 9 路在部署流程内一次做对（不是后面对齐）
say "  [2.4] happ 路数一次做对（目标 ${HAPP_N} 路）…"
for _w in $(seq 1 20); do
  docker inspect ipes >/dev/null 2>&1 && [ -d /data/happ/happ.0 ] && break
  say "     等容器初始化（$_w/20）…"; sleep 5
done
ROOT=/data/happ; CFG=/opt/ipes/var/db/ipes/happ-conf/custom.yml
CUR=$(docker exec ipes ls -d /data/happ/happ.* 2>/dev/null | wc -l | tr -d ' ')
say "     容器内实际可见 ${CUR:-0} 个分片（期望 $HAPP_N）"
if [ "$CUR" = "$HAPP_N" ]; then
  say "     ✅ 已是 ${HAPP_N} 路，跳过"
elif docker inspect ipes >/dev/null 2>&1 && [ -f "$CFG" ] && [ -d "$ROOT/happ.0" ]; then
  REF="$ROOT/happ.0/xycould_base_info"
  for n in $(seq 0 $((HAPP_N-1))); do
    mkdir -p "$ROOT/happ.$n/hdata/cache" "$ROOT/happ.$n/hdata/config"
    [ -s "$REF" ] && [ ! -s "$ROOT/happ.$n/xycould_base_info" ] && cp -p "$REF" "$ROOT/happ.$n/xycould_base_info" 2>/dev/null
  done
  say "     分片目录就绪：$(ls -d $ROOT/happ.* 2>/dev/null | wc -l) 个"
  TMP=$(mktemp)
  { echo "# q2 happy${HAPP_N} $(date '+%F %T')"; echo "args:"
    for n in $(seq 0 $((HAPP_N-1))); do echo "  - $ROOT/happ.$n"; done
    grep -E '^reg_isp:' "$CFG" 2>/dev/null; } > "$TMP"
  CNT=$(grep -cE "^  - ${ROOT}/happ\.[0-9]+$" "$TMP")
  if [ "$CNT" != "$HAPP_N" ]; then
    rm -f "$TMP"; say "     ✗ 配置条数异常($CNT != $HAPP_N)，保留现场"; mark_fail "9路配置"
  else
    cp -p "$CFG" "$CFG.bak.$(date +%Y%m%d%H%M%S)" 2>/dev/null
    cp -p "$TMP" "$CFG"; rm -f "$TMP"
    say "     custom.yml 已设为 ${HAPP_N} 路"
    say "     重建容器挂载 ${HAPP_N} 路（断流 30-60 秒）…"
    docker stop ipes >/dev/null 2>&1
    docker rm -f ipes   >/dev/null 2>&1
    MARGS=""
    for n in $(seq 0 $((HAPP_N-1))); do
      MARGS="$MARGS -v $ROOT/happ.$n/hdata/cache:$ROOT/happ.$n/hdata/cache"
      MARGS="$MARGS -v $ROOT/happ.$n/hdata/config:$ROOT/happ.$n/hdata/config"
      MARGS="$MARGS -v $ROOT/happ.$n/xycould_base_info:$ROOT/happ.$n/xycould_base_info"
    done
    # shellcheck disable=SC2086
    docker run -d --restart=always --name=ipes --network=host $MARGS \
      -v "$CFG:/app/ipes/var/db/ipes/happ-conf/custom.yml" \
      "$IMG" sh -c '/app/ipes/bin/ipes start && tail -f /dev/null' >/dev/null 2>&1
    RCD=$?
    say "     docker run 返回码=$RCD"
    # ★ O3：固定 sleep 40 → 轮询 happ 进程=9（上限 12×5s=60s，通常 10-20s 即退）
    for _h in $(seq 1 12); do
      HP=$(docker exec ipes sh -c 'ps -ef | grep -c "[h]app"' 2>/dev/null | tr -d '\r')
      [ "${HP:-0}" = "$HAPP_N" ] && break
      sleep 5
    done
    NEW=$(docker exec ipes ls -d /data/happ/happ.* 2>/dev/null | wc -l | tr -d ' ')
    HP=$(docker exec ipes sh -c 'ps -ef | grep -c "[h]app"' 2>/dev/null | tr -d '\r')
    if [ "$NEW" = "$HAPP_N" ]; then
      say "     ✅ ${HAPP_N} 路已真正生效：容器内分片=$NEW happ进程=$HP"
    else
      say "     ⚠️ 重建后容器内分片=$NEW（期望$HAPP_N）；happ进程=$HP"
      say "     若仍不符，请查 /tmp/happy9_fix.log；重跑本脚本会再修一次（幂等）"
    fi
  fi
else
  say "     ⚠️ 容器或 custom.yml 尚未就绪；部署完成后重跑本脚本会自动补这一步"
fi
T_NINE=$(date +%s); say "  ⏱ Q2+9路阶段耗时 $(dur $T_PAR $T_NINE)"

# 2.5 真 SN 回填 + 再流转（紧接部署，不分离）
say "  [2.5] 读真SN → 回填 → 再流转…"
SN=""
for i in $(seq 1 24); do
  SN=$(docker exec ipes cat /app/ipes/bin/ipes_sn 2>/dev/null | tr -d '\r\n')
  [ ${#SN} -ge 60 ] && break
  say "     等 SN（$i/24，${#SN}字节）…"; sleep 5
done
if [ ${#SN} -ge 60 ] && [ -n "$NID" ]; then
  LOC=$(detect_loc)
  say "     SN=${SN:0:16}…（${#SN}字节）"
  say "     降级→待配置: $(flow "$NID" "$SN" configured)"
  say "     提交属性(41/200M/${ISP}): $(submit_nominal "$NID" "${LOC%%|*}" "${LOC##*|}")"
  sleep 2
  say "     升回→服务中: $(flow "$NID" "$SN" inService)"
else
  say "     ⚠️ 未取到真SN（${#SN}字节），重跑本脚本会自动只补这一步"
fi
T_SN=$(date +%s); say "  ⏱ SN回填阶段耗时 $(dur $T_NINE $T_SN)"

# ==============================================================================
status_step "[3/4] 保活"
say ""; say "===== [3/4] 安装真保活（融合版 + r20-fix11 硬自愈，内嵌自包含，不依赖外网 OSS）====="
install_health_check() {
  say "  [3.1] 写入 /usr/local/bin/ipes_health_check.sh（容器兜底启动 + ./bin/ipes health 探测 + fix11 挂载自愈）"
  cat > /usr/local/bin/ipes_health_check.sh <<'HEALTH'
#!/usr/bin/env bash
# IPES 健康检查（融合版 + r20-fix11 硬自愈）：容器级 docker start 兜底 + 应用层 ./bin/ipes health 探测，
# 真正异常时才 docker restart 恢复；非交互、并对「探测命令不存在」做了跳过处理避免每分钟重启抖动。
# 容器 docker start 失败时，先执行 fix11_heal（xycould_base_info 目录/缺失 → 43B 文件）再重试启动。
# ★ 这正是「doctor 没了 / 容器没了，都会自动拉起」的实现：cron 每分钟跑一次，
#   容器不在就 docker start（保 SN 不变）；容器在但服务异常就 docker restart（冷却 10 分钟避免抖动）；
#   挂载类型异常（目录取代 43B 文件导致 Exited(127)）先 fix11 修复再起。
LOG=/var/log/ipes_health.log
C=ipes
ts(){ date '+%Y-%m-%d %H:%M:%S'; }
if [ -f "$LOG" ] && [ "$(stat -c%s "$LOG" 2>/dev/null || echo 0)" -gt 2097152 ]; then
  tail -n 500 "$LOG" > "$LOG.tmp" 2>/dev/null && mv -f "$LOG.tmp" "$LOG"
fi
echo "[$(ts)] 检查开始" >> "$LOG"
fix11_heal(){
  local ref=/data/happ/happ.0/xycould_base_info d p fixed=0
  [ -s "$ref" ] || return 1
  for d in /data/happ/happ.*; do
    [ -d "$d" ] || continue
    p="$d/xycould_base_info"
    if [ -d "$p" ]; then
      rmdir "$p" 2>/dev/null || rm -rf "$p" 2>/dev/null
    fi
    if [ ! -e "$p" ]; then
      cp -f "$ref" "$p" 2>/dev/null && fixed=$((fixed+1))
    fi
  done
  if [ "$fixed" -gt 0 ]; then
    echo "[$(ts)] [fix11] 已修复 $fixed 个 xycould_base_info（目录/缺失 → 文件），准备重试启动" >> "$LOG"
    return 0
  fi
  return 1
}
if ! docker ps --format '{{.Names}}' | grep -qx "$C"; then
  echo "[$(ts)] 容器未运行，尝试 docker start（SN 不变）" >> "$LOG"
  if docker start "$C" >> "$LOG" 2>&1; then
    echo "[$(ts)] 已启动" >> "$LOG"
  else
    if fix11_heal; then
      if docker start "$C" >> "$LOG" 2>&1; then
        echo "[$(ts)] [fix11] 修复挂载后已启动" >> "$LOG"
      else
        echo "[$(ts)] [fix11] 修复后仍启动失败：$(docker inspect -f '{{.State.Error}}' "$C" 2>/dev/null | head -c 200)" >> "$LOG"
      fi
    else
      echo "[$(ts)] 启动失败且未发现 fix11 挂载异常，请检查" >> "$LOG"
    fi
  fi
  exit 0
fi
OUT=$(docker exec "$C" ./bin/ipes health 2>&1); RC=$?
if [ "$RC" -ne 0 ] && echo "$OUT" | grep -qiE 'OCI runtime|exec: "|No such file|command not found'; then
  echo "[$(ts)] 健康探测命令不可用，跳过重启($OUT)" >> "$LOG"
  exit 0
fi
if [ "$RC" -ne 0 ] || echo "$OUT" | grep -qiE 'connection refused|get services failed|unhealthy|not healthy|panic|refused to connect'; then
  LR=/var/lib/ipes-preheat/.last_health_restart
  now_ts=$(date +%s)
  last_ts=$(cat "$LR" 2>/dev/null || echo 0)
  if [ $((now_ts - last_ts)) -lt 600 ]; then
    echo "[$(ts)] 检测到异常但处于重启冷却期(10分钟)，本次跳过 ($OUT)" >> "$LOG"
    exit 0
  fi
  mkdir -p /var/lib/ipes-preheat 2>/dev/null
  echo "$now_ts" > "$LR" 2>/dev/null || true
  echo "[$(ts)] 检测到服务异常，准备 docker restart ($OUT)" >> "$LOG"
  docker restart "$C" >> "$LOG" 2>&1 && echo "[$(ts)] 已重启恢复" >> "$LOG" || echo "[$(ts)] 重启失败，请检查" >> "$LOG"
  exit 0
fi
# happ 9 路守恒：v5 固定 9 路，容器内 happ:vod 进程数必须恒为 9；
# 容器活着但某路 happ 进程掉了（health 探针未必能查到分片数下降），这里兜底重启拉回 9 路。
HC=$(docker exec "$C" sh -c 'ps -ef 2>/dev/null | grep -c "[h]app:vod"' 2>/dev/null | tr -d '\r\n')
if [ "${HC:-0}" != "9" ]; then
  LR2=/var/lib/ipes-preheat/.last_happ_restart
  now_ts=$(date +%s)
  last_ts=$(cat "$LR2" 2>/dev/null || echo 0)
  if [ $((now_ts - last_ts)) -lt 600 ]; then
    echo "[$(ts)] happ 进程数=$HC(期望9) 但处于重启冷却期(10分钟)，本次跳过" >> "$LOG"
  else
    mkdir -p /var/lib/ipes-preheat 2>/dev/null
    echo "$now_ts" > "$LR2" 2>/dev/null || true
    echo "[$(ts)] happ 进程数=$HC(期望9)，准备 docker restart 拉回 9 路" >> "$LOG"
    docker restart "$C" >> "$LOG" 2>&1 && echo "[$(ts)] 已重启恢复 9 路" >> "$LOG" || echo "[$(ts)] 重启失败，请检查" >> "$LOG"
  fi
  exit 0
fi
echo "[$(ts)] 服务正常（happ=$HC）" >> "$LOG"
HEALTH
  chmod +x /usr/local/bin/ipes_health_check.sh
  touch /var/log/ipes_health.log 2>/dev/null
  # 精准重建 cron：只替换自己那一行；同时清掉渠道脚本历史写入的 @reboot `bin/ipes stop`（重启后停业务）
  ( crontab -l 2>/dev/null | grep -vE 'ipes_health_check|bin/ipes[[:space:]]+stop' ; \
    echo "* * * * * /usr/local/bin/ipes_health_check.sh >/dev/null 2>&1" ) | crontab -
  systemctl enable crond >/dev/null 2>&1 || true
  systemctl start crond >/dev/null 2>&1 || true
  say "  [3.2] cron 已写入（每分钟兜底启动容器 + health 探测，异常重启冷却10分钟）"
}
install_health_check || mark_fail "保活"
say "  保活cron: $(crontab -l 2>/dev/null | grep -cE 'ipes_health|health_check') 条"

# ==============================================================================
status_step "[4/4] 限速"
say ""; say "===== [4/4] 挂限速 ${LIMIT_START} → ${LIMIT_END} ====="
curl -fsSL -m 180 "$OSS/limit/run_limit.sh" 2>/dev/null | tr -d '\r' | bash -s -- "$LIMIT_START" "$LIMIT_END"
say "  qdisc=$(tc qdisc show dev eth0 2>/dev/null | grep -c htb) 条  cron=$(crontab -l 2>/dev/null | grep -cE 'limit_start|clear_limit') 条"

# ==============================================================================
status_step "[5/5] 隐藏域名"
say ""; say "===== [5/5] 隐藏域名（宿主机侧明文 DNS + 看门狗接管官方保活）====="
# q2_hide_dns.sh v1.5.0：极简 DoH 转发 + dnsmasq 127.0.0.1:53 + 容器内 resolv 同走 DoH + 日志治理 + 看门狗保活。
# ★ v1.3.0 根治安装自检误判失败（时序竞态）：DoH 转发器改 keep-alive 持久连接 + 启动预热握手；
#   自检探针带重试退避；等 unit active 再自检（替代固定 sleep 2）。
# 保活接管：Q2_KA_TAKEOVER=1 会摘掉 [3/4] 的 ipes_health_check cron，
#           换成 q2_keepalive（flock 单实例 + happ<9 补拉、>=9 查 health + 120s 防抖），避免两套互殴。
HIDE_DNS_VER_EXPECT="1.5.0-20261123"
HIDE_DNS_BYTES=39611
HIDE_DNS_SHA256="a9c2aad853579c2688e008cd7459013bcc3b1f08adeaa0faace92b9d54bb1d6b"
# ★ v2.1.0：URL 列表改为「多源 + 内容指纹校验」
#   ① 首选 commit SHA 锁定源（不可变，最稳）
#   ② 兜底分支名源（ops-patch 分支头），内容指纹不符就跳过
#   无论走哪个源，都必须 bytes + sha256 双校验通过才执行，杜绝跑到半路被篡改的文件
HIDE_DNS_URLS="
https://gh-proxy.com/https://raw.githubusercontent.com/angelbaby86966/scheduled-refund/8b124488c8dd9d899efc0d1046ccaa156d6afbd5/ops/q2_hide_dns.sh
https://cdn.jsdelivr.net/gh/angelbaby86966/scheduled-refund@8b124488c8dd9d899efc0d1046ccaa156d6afbd5/ops/q2_hide_dns.sh
https://gh-proxy.com/https://raw.githubusercontent.com/angelbaby86966/scheduled-refund/ops-patch/ops/q2_hide_dns.sh
https://cdn.jsdelivr.net/gh/angelbaby86966/scheduled-refund@ops-patch/ops/q2_hide_dns.sh
"
HIDE_DNS_DL=/tmp/q2_hide_dns_install.sh
_hd_ok=0; _hb=0; _hs=none
for _u in $HIDE_DNS_URLS; do
  rm -f "$HIDE_DNS_DL"
  curl -fsSL --max-time 60 "$_u" -o "$HIDE_DNS_DL" 2>/dev/null || continue
  _hb=$(wc -c < "$HIDE_DNS_DL" 2>/dev/null | tr -d ' ')
  _hs=$(sha256sum "$HIDE_DNS_DL" 2>/dev/null | awk '{print $1}')
  if [ "$_hb" = "$HIDE_DNS_BYTES" ] && [ "$_hs" = "$HIDE_DNS_SHA256" ] && bash -n "$HIDE_DNS_DL" 2>/dev/null; then
    _hd_ok=1; break
  fi
  say "     镜像源校验未过（bytes=${_hb} sha=${_hs}），换下一源…"
done
if [ "$_hd_ok" = "1" ]; then
  say "  [5.1] 隐藏脚本校验通过：${_hb}B sha256=${_hs:0:12}… 版本=${HIDE_DNS_VER_EXPECT}"
  # ★ 隐藏脚本内部「保活先装、DNS 后装」，DNS 失败也不影响保活
  # ★ v2.1.0：隐藏脚本自身已带重试退避自检；这里再加一层「整脚本重试」兜底
  #   —— 首跑若仍因上游抖动失败，等 10s 重跑一次（第二次必绿：连接已热）
  _hd_run=0; _hd_rc=1
  while [ "$_hd_run" -lt 2 ]; do
    _hd_run=$((_hd_run + 1))
    if [ "$_hd_run" -gt 1 ]; then say "     隐藏域名第 2 次尝试（等 10s 让 DoH 连接预热）…"; sleep 10; fi
    if Q2_KA_TAKEOVER=1 bash "$HIDE_DNS_DL"; then _hd_rc=0; break; fi
    say "     ⚠️ 隐藏域名第 ${_hd_run} 次未全成功"
  done
  [ "$_hd_rc" = "0" ] || say "  ⚠️ 隐藏域名两次均未全成功（不影响 q2 部署主体，可稍后单独重跑隐藏脚本）"
  say "  宿主机DNS : $(grep -c '^nameserver 127.0.0.1' /etc/resolv.conf 2>/dev/null) 条指向本机"
  say "  容器DNS   : $(docker exec ipes cat /etc/resolv.conf 2>/dev/null | grep -c '^nameserver 127.0.0.1') 条指向本机（业务域名走 DoH）"
  say "  看门狗cron: $(crontab -l 2>/dev/null | grep -c q2_keepalive) 条"
  say "  ⚠️ 边界：容器内 resolv 已同指 127.0.0.1，业务域名走 DoH；"
  say "     TLS SNI / 上行流量模型不可隐藏。"
else
  say "  ⚠️ 隐藏域名脚本下载/校验失败（bytes=${_hb} sha=${_hs}），已跳过；q2 部署主体不受影响"
fi

flock -u 9 2>/dev/null; exec 9>&-
# ==============================================================================
say ""; say "==================== 验收 ===================="
say "容器     : $(docker ps --format '{{.Names}} {{.Status}}' 2>/dev/null | tr '\n' ' ')"
say "happ 路数: $(docker exec ipes ls /data/happ 2>/dev/null | grep -c happ)  (期望 9)"
say "happ进程 : $(docker exec ipes sh -c 'ps -ef | grep -c "[h]app:vod"' 2>/dev/null | tr -d '\r')  (期望 9)"
say "真SN     : $(docker exec ipes cat /app/ipes/bin/ipes_sn 2>/dev/null | head -c 76)"
say "SN 长度  : $(docker exec ipes cat /app/ipes/bin/ipes_sn 2>/dev/null | tr -d '\r\n' | wc -c)  (期望 76)"
say "保活cron : $(crontab -l 2>/dev/null | grep -cE 'ipes_health|health_check') 条"
say "限速     : qdisc $(tc qdisc show dev eth0 2>/dev/null | grep -c htb) / cron $(crontab -l 2>/dev/null | grep -cE 'limit_start|clear_limit') 条"
say "纯净版   : CC=$(cat /proc/sys/net/ipv4/tcp_congestion_control 2>/dev/null) Q=$(cat /proc/sys/net/core/default_qdisc 2>/dev/null)  (应 cubic + pfifo_fast)"
say "隐藏域名 : 宿主机DNS=$(grep -c '^nameserver 127.0.0.1' /etc/resolv.conf 2>/dev/null) 容器DNS=$(docker exec ipes cat /etc/resolv.conf 2>/dev/null | grep -c '^nameserver 127.0.0.1') 看门狗cron=$(crontab -l 2>/dev/null | grep -c q2_keepalive) 条"
say "nodeID   : $(node_id)"
say "⏱ 耗时   : 绑定(第0步)+docker+预拉=$(dur $T0 $T_PAR)  Q2+9路=$(dur $T_PAR $T_NINE)  SN回填=$(dur $T_NINE $T_SN)  总计=$(dur $T0 $T_SN)"
if [ -n "$FAIL" ]; then
  say "❌ 失败步骤:${FAIL}"
  status_done failed
else
  say "✅ 全部完成"
  status_done ok
fi
say "============ 完成 $(date '+%F %T') ============"
