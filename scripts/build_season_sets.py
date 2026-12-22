import csv
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

# Reuse handcrafted 2026-11-26 Set 3 touches!
SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
from build_11_26_set3 import RALLY_TOUCHES as HANDCRAFTED_1126_SET3  # noqa: E402

SEASON_CSV = Path(r"c:\Users\User\.gemini\antigravity\brain\604763fb-ab55-42f8-a2d9-d5eac8662bbb\rally_log_season_3matches_all.csv")
SETS_OUT_DIR = Path(r"C:\Users\User\.gemini\antigravity\scratch\volleyball-rally-3d\src\data\sets")

NAME_TO_ID = {
    "培華": "peihua",
    "亭甫": "tingfu",
    "江軍": "jiangjun",
    "恩亦Andy": "andy",
    "Andy": "andy",
    "恩亦": "andy",
    "瓊兒": "qionger",
    "曉理": "xiaoli",
    "小柔": "xiaorou",
    "伯瑜": "boyu",
    "Danny": "danny",
    "皓威": "haowei",
    "凱崴": "kaiwei",
    "建富": "jianfu",
    "Jack": "jack",
    "Jessie": "jessie",
    "阿閔": "amin",
    "仲家": "zhongjia",
    "宗勳": "zongxun",
    "慰萱": "weixuan",
    "柯小嫻": "kexiaoxian",
    "黃一翔": "huangyixiang",
}

ID_TO_NAME = {
    "peihua": "培華",
    "tingfu": "亭甫",
    "jiangjun": "江軍",
    "andy": "恩亦Andy",
    "qionger": "瓊兒",
    "xiaoli": "曉理",
    "xiaorou": "小柔",
    "boyu": "伯瑜",
    "danny": "Danny",
    "haowei": "皓威",
    "kaiwei": "凱崴",
    "jianfu": "建富",
    "jack": "Jack",
    "jessie": "Jessie",
    "amin": "阿閔",
    "zhongjia": "仲家",
    "zongxun": "宗勳",
    "weixuan": "慰萱",
    "kexiaoxian": "柯小嫻",
    "huangyixiang": "黃一翔",
}

# Longer names first so "恩亦Andy" matches before "Andy"
SORTED_NAMES = sorted(NAME_TO_ID.keys(), key=len, reverse=True)
NAME_REGEX = re.compile("|".join(re.escape(n) for n in SORTED_NAMES))

# Known mid-set substitutions: (date, set_num, from_rally_num, team, out_pid, in_pid)
MID_SET_SUBS = [
    ("2026-11-26", 4, 34, "left", "tingfu", "kaiwei"),
    ("2026-12-10", 2, 20, "right", "xiaorou", "jessie"),
]

ZONE_BASE = {
    "left": {
        1: (-6.0, 2.8),
        2: (-1.2, 3.1),
        3: (-1.0, 0.0),
        4: (-1.2, -3.1),
        5: (-6.0, -2.8),
        6: (-6.1, 0.0),
    },
    "right": {
        1: (6.0, -2.8),
        2: (1.2, -3.1),
        3: (1.0, 0.0),
        4: (1.2, 3.1),
        5: (6.0, 2.8),
        6: (6.1, 0.0),
    },
}

ACTION_VERBS_REGEX = re.compile(
    r"(?:起跳|高跳|躍起|跳舉|跳傳|背舉|舉球|舉高|高舉|舉給|重扣|扣殺|強扣|輕扣|扣球|扣|強攻|快攻|進攻|攻擊|吊推|巧吊|輕吊|吊球|吊|推攻|輕推|推球|推過網|輕打|點球|拍吊|撥回|處理|送過網|送嗆司|墊高|救高|墊球|墊起|救起|救回|防起|防扣|接起|接發|一傳|修正|修球|觸球|攔死|攔回|攔起|攔網)"
)


def strip_outfit_parens(text):
    """Remove parenthetical outfit descriptions while keeping spatial/zone hints & timestamps."""
    def repl(m):
        inner = m.group(1)
        if re.match(r"^\d+(\.\d+)?s$", inner):
            return f"({inner})"
        keep_kw = ["Z1", "Z2", "Z3", "Z4", "Z5", "Z6", "近側", "遠側", "前景", "後排", "前排", "中場", "中路", "網前", "三米", "打手", "出界", "掛網", "Ace", "探頭", "一傳", "界外"]
        if any(k in inner for k in keep_kw) and len(inner) <= 18:
            return f" {inner} "
        return ""
    return re.sub(r"[（(]([^）)]{1,45})[）)]", repl, text)


def parse_timestamp_sec(clause, serve_sec):
    """Extract earliest timestamp in a clause as seconds relative to serve_sec."""
    m_sec = re.search(r"\((\d+(?:\.\d+)?)s\)", clause)
    if m_sec:
        return float(m_sec.group(1)) - serve_sec

    m_hms = re.search(r"\b(\d{1,2}):(\d{2}):(\d{2}(?:\.\d+)?)\b", clause)
    if m_hms:
        sec = int(m_hms.group(1)) * 3600 + int(m_hms.group(2)) * 60 + float(m_hms.group(3))
        return sec - serve_sec

    m_ms = re.search(r"\b(\d{1,2}):(\d{2}(?:\.\d+)?)\b", clause)
    if m_ms:
        sec = int(m_ms.group(1)) * 60 + float(m_ms.group(2))
        if serve_sec >= 3600 and sec < 1800:
            sec += 3600
        return sec - serve_sec

    return None


def deduce_set_wheels(date_str, set_num, rows):
    """Deduce exact initial 6-player clockwise wheels for Left & Right teams from server history."""
    sub_ins = {
        (team, in_pid): (from_r, out_pid)
        for (d, s, from_r, team, out_pid, in_pid) in MID_SET_SUBS
        if d == date_str and s == set_num
    }

    l_order = []
    r_order = []
    for r in rows:
        srv = NAME_TO_ID[r["server"].strip()]
        side = "left" if r["serving_team"].strip() == "左" else "right"
        if (side, srv) in sub_ins:
            continue
        target = l_order if side == "left" else r_order
        if srv not in target:
            target.append(srv)

    all_mentioned_l = []
    all_mentioned_r = []
    for r in rows:
        pbp = r["play_by_play"]
        for m in NAME_REGEX.finditer(pbp):
            pid = NAME_TO_ID[m.group(0)]
            if pid in l_order or pid in r_order:
                continue
            if any(pid == x[5] for x in MID_SET_SUBS if x[0] == date_str and x[1] == set_num):
                continue
            prefix = pbp[max(0, m.start() - 8):m.start()]
            if "左隊" in prefix or "左場" in prefix:
                if pid not in all_mentioned_l:
                    all_mentioned_l.append(pid)
            elif "右隊" in prefix or "右場" in prefix:
                if pid not in all_mentioned_r:
                    all_mentioned_r.append(pid)

    for pid in all_mentioned_l:
        if len(l_order) < 6 and pid not in l_order:
            l_order.append(pid)
    for pid in all_mentioned_r:
        if len(r_order) < 6 and pid not in r_order:
            r_order.append(pid)

    assert len(l_order) == 6 and len(r_order) == 6, (
        f"{date_str} Set {set_num}: could not find 6 players per team! L={l_order} R={r_order}"
    )

    first_srv_team = "left" if rows[0]["serving_team"].strip() == "左" else "right"
    if first_srv_team == "right":
        l_wheel = [l_order[-1]] + l_order[:-1]
        r_wheel = list(r_order)
    else:
        l_wheel = list(l_order)
        r_wheel = [r_order[-1]] + r_order[:-1]

    return l_wheel, r_wheel


def compute_rally_rotations(date_str, set_num, rows):
    """Compute exact [Z1..Z6] rotations for every rally in a set."""
    l_wheel, r_wheel = deduce_set_wheels(date_str, set_num, rows)
    rot_l = 0
    rot_r = 0
    rotations_per_rally = []
    sync_count = 0

    for row in rows:
        rnum = int(row["rally_num"])
        for (d, s, from_r, team, out_pid, in_pid) in MID_SET_SUBS:
            if d == date_str and s == set_num and rnum == from_r:
                wheel = l_wheel if team == "left" else r_wheel
                if out_pid in wheel:
                    wheel[wheel.index(out_pid)] = in_pid

        srv_team = "left" if row["serving_team"].strip() == "左" else "right"
        win_team = "left" if row["winner"].strip() == "左" else "right"
        srv_id = NAME_TO_ID[row["server"].strip()]

        if srv_team == "left":
            if l_wheel[rot_l % 6] != srv_id and srv_id in l_wheel:
                rot_l = l_wheel.index(srv_id)
                sync_count += 1
        else:
            if r_wheel[rot_r % 6] != srv_id and srv_id in r_wheel:
                rot_r = r_wheel.index(srv_id)
                sync_count += 1

        left_rot = [l_wheel[(rot_l + i) % 6] for i in range(6)]
        right_rot = [r_wheel[(rot_r + i) % 6] for i in range(6)]
        rotations_per_rally.append({"left": left_rot, "right": right_rot})

        if win_team != srv_team:
            if win_team == "left":
                rot_l = (rot_l + 1) % 6
            else:
                rot_r = (rot_r + 1) % 6

    return rotations_per_rally, sync_count


def split_compound_clauses(clean_pbp):
    """
    Systematically split play_by_play into atomic single-action clauses:
    1) Split on punctuation & arrows (`；`, `;`, `→`, `->`, `。`, `!`, `！`, `、`)
    2) Split sequential handoffs (`後由<Name>`, `並由<Name>`, `再由<Name>`, `交由<Name>`)
    3) Split setter-to-hitter compound clauses (`...給...<Name><optional time/zone><Action>`)
    4) Split spike-into-rebound-block clauses (`...遭<Name>...攔回/攔死/攔起`)
    """
    s = clean_pbp
    # Normalize ASCII arrows to Unicode arrows
    s = re.sub(r"\s*->\s*", "；", s)

    # Split "後由/並由/再由/交由 + Player" into two touches!
    s = re.sub(
        r"(?:後由|並由|再由|交由|再給|並給)(" + NAME_REGEX.pattern + r")",
        r"；\1",
        s,
    )

    # Split "給 + optional spatial words + Player + optional time/spatial + ActionVerb"
    # e.g. "Danny05:01舉球給宗勳05:03近網吊推" -> "Danny05:01舉球；宗勳05:03近網吊推"
    # e.g. "Danny04:37舉球給遠側亭甫04:38起跳扣球" -> "Danny04:37舉球給遠側；亭甫04:38起跳扣球"
    s = re.sub(
        r"(給[^；;→。!！，,、]{0,12}?)("
        + NAME_REGEX.pattern
        + r")((?:\s*\d{1,2}:\d{2}(?:\.\d+)?\s*)?[^；;→。!！，,、]{0,10}?"
        + ACTION_VERBS_REGEX.pattern
        + r")",
        r"\1；\2\3",
        s,
    )

    # Split "遭/被 + Blocker + ...攔回/攔死/攔起/攔網彈回" into attacker spike + blocker touch!
    s = re.sub(
        r"((?:遭|被)(?:左隊|右隊)?(?:前排|遠側|近側|中路)?(?:" + NAME_REGEX.pattern + r")(?:[^；;→。!！，,、]{0,14}?(?:攔死|攔回|攔起|攔網彈回|單人攔|雙人攔)))",
        r"；\1",
        s,
    )

    raw_clauses = [c.strip() for c in re.split(r"[；;→。!！、]", s) if c.strip()]

    clauses = []
    for c in raw_clauses:
        sub = [x.strip() for x in re.split(r"[，,]", c) if x.strip()]
        for part in sub:
            has_player = bool(NAME_REGEX.search(part))
            has_action = bool(ACTION_VERBS_REGEX.search(part)) or any(
                k in part for k in ["發球", "跳發", "跳飄", "掛網", "界外", "出界", "落地", "死球", "得分", "天花板", "打手", "擦網", "觸球", "連擊", "持球"]
            )
            if clauses and not has_player and not has_action:
                clauses[-1] = clauses[-1] + "，" + part
            else:
                clauses.append(part)

    return clauses


def infer_z(text, team, zone, default_z=None):
    """Infer court Z coordinate (+4.5 foreground/near, -4.5 far) from Chinese spatial text."""
    if any(k in text for k in ["近側", "前景", "近端", "近網", "近鏡頭", "近邊"]):
        return 3.15
    if any(k in text for k in ["遠側", "遠端", "遠網", "遠邊"]):
        return -3.15
    if any(k in text for k in ["4號位", "四號位", "Z4"]):
        return -3.25 if team == "left" else 3.25
    if any(k in text for k in ["2號位", "二號位", "Z2"]):
        return 3.25 if team == "left" else -3.25
    if any(k in text for k in ["中路", "網中", "中網", "前中", "後中", "中場", "中央", "Z3", "Z6", "快攻"]):
        return 0.0
    if any(k in text for k in ["左側", "前左", "後左"]):
        return -2.75 if team == "left" else 2.75
    if any(k in text for k in ["右側", "前右", "後右"]):
        return 2.75 if team == "left" else -2.75
    if default_z is not None:
        return default_z
    if zone is not None:
        return ZONE_BASE[team][zone][1]
    return 0.0


def infer_depth_x(text, team, zone, default_abs_x):
    """Respect explicit depth cues in the actor's portion (before pass destination words like 送到/傳給)."""
    sign = -1.0 if team == "left" else 1.0
    # Only read spatial depth BEFORE destination prepositions ("送到", "送至", "傳給", "送往")
    actor_text = re.split(r"(?:送到|送至|送往|傳至|傳給|飛向|落向)", text)[0]
    if any(k in actor_text for k in ["底線外", "場外", "後場外"]):
        return sign * 9.45
    if any(k in actor_text for k in ["網前", "網口", "近網", "前排", "網中", "中網", "貼網"]):
        return sign * 1.15
    if any(k in actor_text for k in ["三米線", "中場", "中前"]):
        return sign * 3.15
    if any(k in actor_text for k in ["後排", "後場", "底線"]):
        return sign * 5.95
    if default_abs_x is None and zone is not None:
        return ZONE_BASE[team][zone][0]
    return sign * default_abs_x


def infer_action_and_pos(clause, pid, team, zone, is_first, prev_touch):
    """Classify volleyball action & realistic 3D contact coordinate from an atomic Chinese clause."""
    sign = -1.0 if team == "left" else 1.0
    z = infer_z(clause, team, zone)

    # 1. Serve (ONLY allowed for touch 0)
    if is_first:
        is_jump = any(k in clause for k in ["跳發", "跳躍發球", "跳飄", "小跳"])
        sz = 2.95 if team == "left" else -2.95
        return ("jump_serve" if is_jump else "serve"), [sign * 9.05, 2.60 if is_jump else 2.22, sz]

    # 2. Block kill / block touch
    if any(k in clause for k in ["攔死", "正面攔", "攔網得分", "單人攔死", "攔網直接"]):
        bz = prev_touch["pos"][2] if prev_touch else z
        return "block_kill", [sign * 0.42, 2.75, max(-4.0, min(4.0, bz))]
    if any(k in clause for k in ["攔回", "輕攔", "有效攔起", "撐起", "攔網減速", "觸攔網", "打中攔網", "攔網手", "攔網彈回"]):
        bz = prev_touch["pos"][2] if prev_touch else z
        return "block_touch", [sign * 0.45, 2.72, max(-4.0, min(4.0, bz))]

    # 3. Jump set / Set (CHECK BEFORE tip/spike so "舉球給..." NEVER becomes a spike!)
    if any(k in clause for k in ["跳舉", "跳傳", "背舉"]):
        x = infer_depth_x(clause, team, zone, 1.05)
        sz = 0.0 if ("中" in clause or zone == 3) else max(-2.5, min(2.5, z * 0.45))
        return "jump_set", [x, 2.50, sz]
    if any(k in clause for k in ["舉球", "高舉", "舉高", "舉給", "修正舉", "長傳", "托舉", "墊舉", "二傳", "修正給", "修正墊給"]):
        x = infer_depth_x(clause, team, zone, 1.05)
        sz = 0.0 if ("中" in clause or zone == 3) else max(-2.6, min(2.6, z * 0.45))
        return "set", [x, 2.25, sz]

    # 4. Spike / Attack
    if any(k in clause for k in ["重扣", "扣殺", "強扣", "扣球", "斜線扣", "直線扣", "強攻", "快攻", "後排攻擊", "後排起跳", "壓球", "探頭", "打死", "攻過"]):
        is_backrow = any(k in clause for k in ["後排", "三米線", "後攻"])
        x = sign * (3.10 if is_backrow else 0.85)
        y = 2.92 if any(k in clause for k in ["重扣", "高跳", "扣殺"]) else 2.84
        return "spike", [x, y, max(-3.8, min(3.8, z))]

    # 5. Tip / Push / Dump / Net touch-back
    if any(k in clause for k in ["吊球", "巧吊", "輕吊", "輕扣", "推攻", "二次", "點球", "拍吊", "輕推", "輕打", "處理過網", "推過網", "推球", "撥回", "吊推"]):
        x = infer_depth_x(clause, team, zone, 0.90)
        return "tip", [x, 2.64, max(-3.6, min(3.6, z))]

    # 6. Net touch / deflection ("網前觸球" -> stays right at the net!)
    if "觸球" in clause or "修球" in clause:
        x = infer_depth_x(clause, team, zone, 1.15 if zone in (2, 3, 4) else 3.2)
        y = 2.35 if ("跳" in clause or "網前" in clause) else 1.25
        return ("tip" if y > 2.0 else "dig"), [x, y, max(-3.5, min(3.5, z))]

    # 7. Dive dig / Super dig
    if any(k in clause for k in ["飛撲", "魚躍", "跪地", "坐地", "滾翻", "神救", "倒地", "貼地"]):
        x = infer_depth_x(clause, team, zone, 3.2 if ("前撲" in clause or "前衝" in clause) else 5.85)
        return "dive_dig", [x, 0.52, max(-3.8, min(3.8, z))]

    # 8. Freeball over
    if any(k in clause for k in ["嗆司", "送過網", "墊送", "高球過網", "送回", "送球過網"]):
        x = infer_depth_x(clause, team, zone, 4.4 if ("後排" in clause or "場中" in clause) else 2.6)
        return "freeball", [x, 1.25, max(-3.6, min(3.6, z))]

    # 9. Dig / Bump-high / Defense (now includes 墊高 / 救高 / 墊給!)
    if any(k in clause for k in ["墊高", "救高", "墊給", "防起", "防扣", "墊救", "救起", "救回", "起球", "墊起", "搶救", "撈起", "保護"]):
        x = infer_depth_x(clause, team, zone, 3.6 if ("墊高" in clause and zone in (2, 3, 4)) else 5.5)
        dz = (5.2 if z >= 0 else -5.2) if "邊線外" in clause else max(-3.8, min(3.8, z))
        return "dig", [x, 0.98, dz]

    # 10. Receive / Pass
    if any(k in clause for k in ["接發", "一傳", "墊接", "接起", "上手接", "穩接", "接球"]):
        x = infer_depth_x(clause, team, zone, 5.85)
        y = 1.48 if ("上手" in clause or "高手" in clause) else 1.08
        return "receive", [x, y, max(-3.6, min(3.6, z))]

    # Fallback: respect depth cues & player's zone!
    if prev_touch:
        prev_team = prev_touch.get("_team")
        if prev_team != team:
            x = infer_depth_x(clause, team, zone, 1.4 if zone in (2, 3, 4) else 5.7)
            return "receive", [x, 1.08, max(-3.4, min(3.4, z))]
        elif prev_touch["action"] in ("receive", "dig", "dive_dig"):
            x = infer_depth_x(clause, team, zone, 1.15)
            return "set", [x, 2.25, 0.0]
        else:
            x = infer_depth_x(clause, team, zone, 0.90)
            return "spike", [x, 2.75, max(-3.4, min(3.4, z))]

    return "pass", [infer_depth_x(clause, team, zone, 4.5), 1.15, max(-3.4, min(3.4, z))]


def parse_rally_from_csv(row, rot_info, date_str, set_num):
    """Parse a single CSV row into a clean, physically valid rally spec."""
    rid = int(row["rally_num"])
    serve_sec = int(row["serve_sec_orig"])
    end_sec = int(row["end_sec_orig"])
    real_dur = max(2.2, float(end_sec - serve_sec))

    srv_team = "left" if row["serving_team"].strip() == "左" else "right"
    win_team = "left" if row["winner"].strip() == "左" else "right"
    srv_id = NAME_TO_ID[row["server"].strip()]
    summary = row["events_summary"].strip()
    pbp_raw = row["play_by_play"].strip()

    p_team = {}
    p_zone = {}
    for idx, pid in enumerate(rot_info["left"]):
        p_team[pid] = "left"
        p_zone[pid] = idx + 1
    for idx, pid in enumerate(rot_info["right"]):
        p_team[pid] = "right"
        p_zone[pid] = idx + 1

    clean_pbp = strip_outfit_parens(pbp_raw)
    clean_pbp = re.sub(r"【[^】]*】", "", clean_pbp)

    clauses = split_compound_clauses(clean_pbp)

    touches = []
    serve_action = "jump_serve" if any(k in (clauses[0] if clauses else "") for k in ["跳發", "跳躍發球", "跳飄", "小跳"]) else "serve"
    srv_sign = -1.0 if srv_team == "left" else 1.0
    srv_z = 2.95 if srv_team == "left" else -2.95

    touches.append({
        "t": 0.50,
        "playerId": srv_id,
        "_team": srv_team,
        "action": serve_action,
        "pos": [srv_sign * 9.05, 2.60 if serve_action == "jump_serve" else 2.22, srv_z],
        "headline": f"{ID_TO_NAME[srv_id]} 1號位{'跳發' if serve_action == 'jump_serve' else '發球'}",
        "detail": clauses[0][:70] if clauses else f"{ID_TO_NAME[srv_id]}發球過網。",
        "_raw_t": 0.0,
    })

    dead_clause_text = ""
    failed_defender = None

    for c_idx, clause in enumerate(clauses):
        if c_idx == 0 and any(k in clause for k in ["發球", "跳發", "跳飄"]) and srv_id in [NAME_TO_ID[m.group(0)] for m in NAME_REGEX.finditer(clause)]:
            if not any(k in clause for k in ["掛網", "出界", "界外", "失誤", "未過網"]):
                continue

        # Skip pure post-point / celebration / next-server / emotional remarks
        if any(k in clause for k in [
            "準備發球", "繼續發球", "續發", "保發", "換發", "輪轉由", "輪轉至", "發下一球",
            "擊掌", "慶祝", "脫去", "滾回", "大喊", "放棄", "懊惱", "拍背", "示意界外",
            "接住球", "撿球", "扶額", "雙手攤開", "示意為何沒接"
        ]):
            if any(k in clause for k in ["得分", "落地", "死球", "界外", "出界"]):
                dead_clause_text += " " + clause
            continue

        has_ball_verb = bool(ACTION_VERBS_REGEX.search(clause)) or any(k in clause for k in [
            "接", "墊", "傳", "舉", "托", "扣", "殺", "攻", "吊", "推", "點", "打", "拍", "撥",
            "救", "防", "撈", "挑", "送", "處理", "攔", "觸", "壓", "爭球", "連擊", "持球", "失誤",
            "死球", "落地", "出界", "界外", "掛網", "不及", "未果", "閃避", "讓球", "目送", "得分", "天花板"
        ])
        if not has_ball_verb:
            continue

        rel_t = parse_timestamp_sec(clause, serve_sec)
        mentioned = []
        for m in NAME_REGEX.finditer(clause):
            pid = NAME_TO_ID[m.group(0)]
            if pid in p_team and pid not in mentioned:
                mentioned.append(pid)

        is_outcome_clause = (
            any(k in clause for k in ["死球", "落地", "出界", "界外", "掛網", "未救起", "不及", "未果", "閃避", "讓球", "目送", "無人碰觸", "無人觸碰", "得分"])
            and not any(k in clause for k in ["舉球", "高舉", "跳舉", "重扣", "扣殺", "起跳扣", "斜線扣", "接發到位", "穩接", "攔死", "攔回"])
        )

        if is_outcome_clause:
            dead_clause_text += " " + clause
            loser_team = "right" if win_team == "left" else "left"
            for pid in mentioned:
                if p_team.get(pid) == loser_team and any(k in clause for k in ["不及", "未果", "未救", "撲救", "飛撲", "追救", "防扣", "低身", "倒地", "跪地", "滑倒"]):
                    failed_defender = pid
            continue

        if not mentioned:
            continue

        primary_pid = mentioned[0]
        blockers = []
        if len(mentioned) >= 2 and "攔" in clause:
            p_side = p_team[primary_pid]
            for other in mentioned[1:]:
                if p_team[other] != p_side:
                    blockers.append(other)

        team = p_team[primary_pid]
        zone = p_zone[primary_pid]
        prev = touches[-1]
        action, pos = infer_action_and_pos(clause, primary_pid, team, zone, False, prev)

        # If this clause is a blocker touch right after an opponent's spike, also attach blocker(s) to the previous spike!
        if action in ("block_kill", "block_touch") and prev.get("_team") != team:
            blk_list = [pid for pid in mentioned if p_team.get(pid) == team][:2]
            if blk_list:
                prev["blockers"] = blk_list

        clean_head = re.sub(r"\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:\(\d+(?:\.\d+)?s\))?", "", clause).strip(" 、，。給")
        if len(clean_head) > 32:
            clean_head = clean_head[:31] + "…"

        tc = {
            "t": None,
            "playerId": primary_pid,
            "_team": team,
            "action": action,
            "pos": pos,
            "headline": clean_head or f"{ID_TO_NAME[primary_pid]} 觸球",
            "detail": clause[:92],
            "_raw_t": rel_t,
        }
        if blockers:
            tc["blockers"] = blockers[:2]
        touches.append(tc)

        if blockers and any(k in clause for k in ["打手出界", "借手出界", "打中", "擦到攔網"]):
            bt = p_team[blockers[0]]
            touches.append({
                "t": None,
                "playerId": blockers[0],
                "_team": bt,
                "action": "block_touch",
                "pos": [(-0.44 if bt == "left" else 0.44), 2.72, pos[2]],
                "headline": f"擦 {ID_TO_NAME[blockers[0]]} 攔網手變向",
                "detail": clause[:80],
                "hideEvent": True,
                "_raw_t": (rel_t + 0.18) if rel_t is not None else None,
            })

    # ===== APPEND ACCURATE TERMINAL / DEAD-BALL NODE =====
    last = touches[-1]
    loser_team = "right" if win_team == "left" else "left"
    loser_sign = -1.0 if loser_team == "left" else 1.0
    win_sign = -1.0 if win_team == "left" else 1.0
    full_outcome = dead_clause_text + " " + summary + " " + pbp_raw[-90:]

    is_net_fault = any(k in full_outcome for k in ["掛網", "網帶", "未過網", "標誌桿", "標誌竿", "觸網"]) and not any(
        k in full_outcome for k in ["翻滾", "滾落", "過網得分"]
    )
    is_out_fault = any(k in full_outcome for k in ["出界", "界外", "底線外", "邊線外"]) and not any(
        k in full_outcome for k in ["打手出界", "借手出界"]
    )
    is_tool_out = any(k in full_outcome for k in ["打手出界", "借手出界"])
    is_ceiling = any(k in full_outcome for k in ["天花板", "燈架"])
    is_net_rollover = any(k in full_outcome for k in ["擦到網上沿", "擦網翻滾", "白帶後翻滾"])
    is_block_kill = "block_kill" in summary or last["action"] == "block_kill"

    if last["action"] in ("spike", "tip") and last["_team"] == win_team and not is_net_fault and not is_out_fault:
        last["action"] = "kill"

    if is_ceiling:
        cx = loser_sign * 5.8
        cz = last["pos"][2] * 0.4
        touches.append({
            "t": None,
            "_team": win_team,
            "team": win_team,
            "action": "ceiling",
            "pos": [cx, 7.50, cz],
            "headline": "球直衝天花板燈架下墜",
            "detail": "球擊中上方天花板燈架垂直墜落死球。",
            "_raw_t": None,
        })
        end_pos = [cx, 0.14, cz]
        end_act = "score"
        end_head = f"球落界內死球（{'左隊' if win_team == 'left' else '右隊'} {row['score_after']}）"
    elif is_net_rollover:
        touches.append({
            "t": None,
            "_team": win_team,
            "team": win_team,
            "action": "net",
            "pos": [0.0, 2.44, 0.3],
            "headline": "球擦網上沿白帶翻滾過網",
            "detail": "球擦網帶後翻滾垂直墜落對方網前！",
            "_raw_t": None,
        })
        end_pos = [loser_sign * 0.95, 0.14, 0.45]
        end_act = "score"
        end_head = f"球翻滾落地得分（{'左隊' if win_team == 'left' else '右隊'} {row['score_after']}）"
    elif is_net_fault:
        nz = -4.40 if "遠" in full_outcome and "標誌" in full_outcome else (4.40 if "近" in full_outcome and "標誌" in full_outcome else max(-3.6, min(3.6, last["pos"][2] * 0.8)))
        end_pos = [loser_sign * 0.16, 1.96, nz]
        end_act = "net"
        end_head = f"掛網／觸標誌桿失誤（{'左隊' if win_team == 'left' else '右隊'} {row['score_after']}）"
    elif is_out_fault:
        if "邊線" in full_outcome:
            oz = 5.55 if "近" in full_outcome else (-5.55 if "遠" in full_outcome else (5.55 if last["pos"][2] >= 0 else -5.55))
            end_pos = [win_sign * 4.2, 0.14, oz]
        else:
            oz = max(-3.4, min(3.4, -last["pos"][2] * 0.5))
            end_pos = [win_sign * 10.05, 0.14, oz]
        end_act = "error"
        end_head = f"球飛出界外失誤（{'左隊' if win_team == 'left' else '右隊'} {row['score_after']}）"
    elif is_tool_out:
        if "邊線" in full_outcome:
            oz = 5.65 if "近" in full_outcome else (-5.65 if "遠" in full_outcome else (5.65 if last["pos"][2] >= 0 else -5.65))
            end_pos = [loser_sign * 3.5, 0.14, oz]
        else:
            end_pos = [loser_sign * 10.0, 0.14, max(-3.5, min(3.5, -last["pos"][2] * 0.6))]
        end_act = "score"
        end_head = f"打手出界得分（{'左隊' if win_team == 'left' else '右隊'} {row['score_after']}）"
    elif is_block_kill:
        end_pos = [loser_sign * 2.15, 0.14, max(-3.2, min(3.2, last["pos"][2] * 0.8))]
        end_act = "score"
        end_head = f"攔網直接得分（{'左隊' if win_team == 'left' else '右隊'} {row['score_after']}）"
    else:
        if "前" in dead_clause_text and "後" not in dead_clause_text:
            lx = loser_sign * 2.65
        elif "中前" in dead_clause_text or "網前" in dead_clause_text:
            lx = loser_sign * 2.95
        else:
            lx = loser_sign * 5.95
        default_lz = max(-3.2, min(3.2, -last["pos"][2] * 0.72))
        lz = infer_z(dead_clause_text, loser_team, None, default_z=default_lz)
        end_pos = [lx, 0.14, max(-3.8, min(3.8, lz))]
        end_act = "score"
        end_head = f"{'左隊' if win_team == 'left' else '右隊'}得分（{row['score_after']}）"

    terminal = {
        "t": None,
        "_team": win_team,
        "team": win_team,
        "action": end_act,
        "pos": end_pos,
        "headline": end_head,
        "detail": (dead_clause_text.strip()[:95] or summary or end_head),
        "segType": "dead",
        "_raw_t": real_dur,
    }
    if failed_defender:
        terminal["defenderId"] = failed_defender
    touches.append(terminal)

    # ===== ASSIGN STRICTLY MONOTONIC, REALISTIC TIMESTAMPS =====
    n = len(touches)
    min_needed = 0.50 + sum(
        0.22 if touches[i]["action"] in ("block_kill", "block_touch")
        else 0.72 if touches[i - 1]["action"] in ("spike", "kill")
        else 1.15
        for i in range(1, n)
    )
    target_end = max(min_needed, min(real_dur + 0.50, min_needed * 1.45 + 1.5))

    touches[0]["t"] = 0.50
    touches[-1]["t"] = round(target_end, 2)

    weights = []
    for i in range(1, n):
        prev_a = touches[i - 1]["action"]
        curr_a = touches[i]["action"]
        if curr_a in ("block_kill", "block_touch"):
            w = 0.22
        elif curr_a == "net" and prev_a in ("spike", "kill"):
            w = 0.25
        elif prev_a in ("spike", "kill", "block_kill"):
            w = 0.65
        elif prev_a in ("serve", "jump_serve"):
            w = 1.45
        elif prev_a in ("set", "jump_set"):
            w = 1.35
        else:
            w = 1.15
        weights.append(w)

    total_w = sum(weights) or 1.0
    span = target_end - 0.50
    acc = 0.50
    for i in range(1, n - 1):
        acc += span * (weights[i - 1] / total_w)
        raw_t = touches[i].get("_raw_t")
        if raw_t is not None and 0.1 < raw_t < real_dur:
            cand = 0.50 + (raw_t / max(0.5, real_dur)) * span
            acc = acc * 0.55 + cand * 0.45
        acc = max(touches[i - 1]["t"] + 0.18, min(target_end - 0.18 * (n - 1 - i), acc))
        touches[i]["t"] = round(acc, 2)

    clean_touches = []
    prev_t = 0.0
    for tc in touches:
        t_val = round(max(prev_t + 0.15, float(tc["t"])), 2)
        prev_t = t_val
        out = {k: v for k, v in tc.items() if not k.startswith("_")}
        out["t"] = t_val
        clean_touches.append(out)

    score_l, score_r = [int(x) for x in row["score_after"].strip().split(":")]
    date_label = f"{int(date_str.split('-')[1])}/{int(date_str.split('-')[2])}"

    return {
        "id": rid,
        "setLabel": f"{date_label} Set {set_num}",
        "serveTimeLabel": row["serve_time"].strip(),
        "deadTimeLabel": row["end_time"].strip(),
        "matchStartSec": serve_sec - 0.5,
        "scoreAfter": {"left": score_l, "right": score_r},
        "serverTeam": srv_team,
        "serverId": srv_id,
        "winnerTeam": win_team,
        "youtubeUrl": row["youtube_url"].strip(),
        "summary": summary,
        "playByPlayRaw": pbp_raw,
        "rotations": rot_info,
        "touches": clean_touches,
    }


def main():
    with SEASON_CSV.open("r", encoding="utf-8-sig", newline="") as f:
        all_rows = list(csv.DictReader(f))

    grouped = defaultdict(list)
    for r in all_rows:
        grouped[(r["match_date"].strip(), int(r["set_num"]))].append(r)

    SETS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    for old in SETS_OUT_DIR.glob("*.json"):
        old.unlink()

    total_rallies = 0
    total_syncs = 0

    for (date_str, set_num), rows in sorted(grouped.items()):
        rows.sort(key=lambda x: int(x["rally_num"]))
        rotations_list, syncs = compute_rally_rotations(date_str, set_num, rows)
        total_syncs += syncs

        date_label = f"{int(date_str.split('-')[1])}/{int(date_str.split('-')[2])}"
        prev_l, prev_r = 0, 0
        compiled_rallies = []

        team_by_player = {}
        for rot in rotations_list:
            for pid in rot["left"]:
                team_by_player[pid] = "left"
            for pid in rot["right"]:
                team_by_player[pid] = "right"

        for idx, row in enumerate(rows):
            rid = int(row["rally_num"])
            rot_info = rotations_list[idx]

            if date_str == "2026-11-26" and set_num == 3 and rid in HANDCRAFTED_1126_SET3:
                score_l, score_r = [int(x) for x in row["score_after"].strip().split(":")]
                rally_obj = {
                    "id": rid,
                    "setLabel": f"{date_label} Set {set_num}",
                    "serveTimeLabel": row["serve_time"].strip(),
                    "deadTimeLabel": row["end_time"].strip(),
                    "matchStartSec": int(row["serve_sec_orig"]) - 0.5,
                    "scoreBefore": {"left": prev_l, "right": prev_r},
                    "scoreAfter": {"left": score_l, "right": score_r},
                    "serverTeam": "left" if row["serving_team"].strip() == "左" else "right",
                    "serverId": NAME_TO_ID[row["server"].strip()],
                    "winnerTeam": "left" if row["winner"].strip() == "左" else "right",
                    "youtubeUrl": row["youtube_url"].strip(),
                    "summary": row["events_summary"].strip(),
                    "playByPlayRaw": row["play_by_play"].strip(),
                    "rotations": rot_info,
                    "touches": HANDCRAFTED_1126_SET3[rid],
                }
            else:
                rally_obj = parse_rally_from_csv(row, rot_info, date_str, set_num)
                rally_obj["scoreBefore"] = {"left": prev_l, "right": prev_r}

            last_t = 0.0
            for tc in rally_obj["touches"]:
                assert tc["t"] > last_t, f"{date_str} S{set_num} R{rid}: non-monotonic t={tc['t']} <= {last_t}"
                last_t = tc["t"]

            compiled_rallies.append(rally_obj)
            prev_l = rally_obj["scoreAfter"]["left"]
            prev_r = rally_obj["scoreAfter"]["right"]

        dataset = {
            "schemaVersion": 1,
            "date": date_str,
            "dateLabel": date_label,
            "setNumber": set_num,
            "setLabel": f"Set {set_num}",
            "title": f"{date_label} · Set {set_num}",
            "finalScore": {"left": prev_l, "right": prev_r},
            "teamNames": {"left": "左隊", "right": "右隊"},
            "teamByPlayer": team_by_player,
            "rallies": compiled_rallies,
        }

        out_file = SETS_OUT_DIR / f"{date_str}-set{set_num}.json"
        out_file.write_text(json.dumps(dataset, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        size_kb = out_file.stat().st_size / 1024
        avg_touches = sum(len(r["touches"]) for r in compiled_rallies) / len(compiled_rallies)
        print(f"  {out_file.name}: {len(compiled_rallies)} rallies ({prev_l}:{prev_r}), avg {avg_touches:.1f} touches, syncs={syncs}, {size_kb:.1f} KB")
        total_rallies += len(compiled_rallies)

    print(f"\nDONE! Generated {len(grouped)} sets, {total_rallies} total rallies (rotation syncs={total_syncs}).")


if __name__ == "__main__":
    main()
