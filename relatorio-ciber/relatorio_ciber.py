"""
Relatório de cibersegurança (PDF) - Optikus

Recebe o "snapshot" da tela (JSON enviado por public/js/ciberseguranca.js, via a rota
POST /ciberseguranca/relatorio da aplicação Node) e devolve um PDF com:
resumo, explicação do que está acontecendo, indicadores, eventos suspeitos, gráficos,
recomendações e a data/hora de criação.

Uso como serviço:   pip install -r requirements.txt
                    python relatorio_ciber.py            (porta 5000, rota POST /relatorio)
Uso por linha de comando:
                    python relatorio_ciber.py snapshot.json saida.pdf
"""
import io
import json
import sys
import textwrap
from datetime import datetime
from zoneinfo import ZoneInfo

import matplotlib
matplotlib.use("Agg")
import matplotlib.dates as mdates
import matplotlib.pyplot as plt
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (Image, KeepTogether, PageBreak, Paragraph,
                                SimpleDocTemplate, Spacer, Table, TableStyle)

# Identidade visual Optikus (mesma da dashboard)
NAVY, AZUL, CLARO = colors.HexColor("#102b50"), colors.HexColor("#173e69"), colors.HexColor("#eaf0f7")
MUDO, BORDA = colors.HexColor("#475569"), colors.HexColor("#dce4ed")
COR_SEV = {"Crítico": ("#fee2e2", "#991b1b"), "Atenção": ("#fef3c7", "#92400e")}
COR_NIVEL = {"Baixo": "#166534", "Moderado": "#92400e", "Alto": "#991b1b", "Crítico": "#991b1b"}
FUSO = ZoneInfo("America/Sao_Paulo")

ss = getSampleStyleSheet()
H1 = ParagraphStyle("H1", parent=ss["Heading1"], fontName="Helvetica-Bold", fontSize=15, textColor=NAVY, spaceBefore=12, spaceAfter=6)
TXT = ParagraphStyle("TXT", parent=ss["BodyText"], fontName="Helvetica", fontSize=10, leading=14.5, textColor=colors.HexColor("#263b53"), alignment=TA_LEFT)
CEL = ParagraphStyle("CEL", parent=TXT, fontSize=8.5, leading=11)
CEL_B = ParagraphStyle("CEL_B", parent=CEL, fontName="Helvetica-Bold", textColor=NAVY)
NOTA = ParagraphStyle("NOTA", parent=TXT, fontSize=8.5, leading=12, textColor=MUDO)

RECOMENDACOES = {
    "Latência": "Latência acima do limite: verifique se há picos de requisições vindos de poucos IPs, revise regras de firewall e limites de taxa e acione o provedor se o volume persistir.",
    "Jitter": "Jitter acima do limite: o link está instável ou congestionado. Confirme se o congestionamento é interno ou externo (flood/DDoS) e priorize o tráfego do VMS e das câmeras.",
    "Perda": "Perda de pacotes acima do limite: o link pode estar saturado. Verifique a origem do tráfego, aplique limite de taxa e acione o provedor se a perda persistir.",
    "Interrupção": "Segundos perdidos acima do limite: houve interrupções de rede. Correlacione com o horário dos eventos de latência e perda e verifique indisponibilidade induzida por ataque.",
    "Cryptojacking": "CPU alta e sustentada: liste os processos com maior consumo, compare com o comportamento habitual e procure binários desconhecidos ou tarefas agendadas novas.",
    "Memória": "Uso de memória fora do padrão: verifique processos residentes e serviços recém-instalados antes de reiniciar o servidor.",
    "Gravação": "Disco acima do limite ou com crescimento brusco: verifique alterações em massa de arquivos, extensões incomuns e logs em crescimento anormal.",
}

# Casas decimais usadas quando o snapshot não informa "casas" para o componente
CASAS_PADRAO = 1


def _agora():
    return datetime.now(FUSO)


def _explicacao(s):
    """Texto que explica, em linguagem simples, o que o relatório mostra."""
    p = []
    srv, j = s["servidor"], s["janela_min"]
    p.append(
        f"Este relatório resume o comportamento do servidor <b>{srv['hostname']}</b> ({srv.get('responsabilidade', '-')}, "
        f"IP {srv.get('ip', '-')}) nos últimos <b>{j} minutos</b>, a partir das capturas de CPU, memória (RAM), disco e rede "
        "(latência, jitter, perda de pacotes e segundos perdidos). Ele não analisa pacotes "
        "nem logs: procura <b>comportamentos fora do padrão</b> nesses componentes que costumam acompanhar ataques."
    )
    cor = COR_NIVEL.get(s["nivel"], "#102b50")
    p.append(
        f"O <b>índice de risco</b> está em <b><font color='{cor}'>{s['indice']}/100 ({s['nivel']})</font></b>, "
        f"com <b>{s['criticos']}</b> evento(s) crítico(s) e <b>{s['atencao']}</b> de atenção."
    )
    if s["criticos"] + s["atencao"] == 0:
        p.append("Nenhum indício relevante foi encontrado: os componentes se mantiveram dentro dos limites e do comportamento habitual.")
    else:
        p.append(f"O indício mais forte é: <b>{s['hipotese_principal']}</b>. Isso significa que o componente "
                 "correspondente passou dos limites de alerta ou crítico cadastrados para este servidor, ou saiu bruscamente do seu padrão recente.")
        ativos = [e for e in s["eventos"] if e["situacao"] == "Ativo"]
        if ativos:
            p.append(f"<b>{len(ativos)} evento(s) seguem ativos</b> no momento da geração e merecem atenção prioritária.")
    seg = s.get("seguranca")
    if seg:
        v = seg["vulnerabilidades"]
        txt = (f"Na <b>análise de segurança</b>, a conformidade média está em <b>{seg['media_conformidade']}/100</b> "
               f"(meta mínima {seg['meta']}) e as vulnerabilidades críticas abertas foram de <b>{v['criticas'][0]}</b> "
               f"({v['meses'][0]}) para <b>{v['criticas'][-1]}</b> ({v['meses'][-1]}).")
        if seg["dominios_abaixo_meta"]:
            txt += f" Há <b>{len(seg['dominios_abaixo_meta'])} de {len(seg['dominios'])}</b> domínios abaixo da meta."
        if seg["zonas_risco_alto"]:
            txt += " Zonas de rede com risco alto: <b>" + ", ".join(seg["zonas_risco_alto"]) + "</b>."
        p.append(txt)
    return p


def _img(fig, largura_mm):
    buf = io.BytesIO()
    fig.savefig(buf, format="png", bbox_inches="tight")
    plt.close(fig)
    buf.seek(0)
    w, h = ImageReader(buf).getSize()
    buf.seek(0)
    return Image(buf, width=largura_mm * mm, height=largura_mm * mm * h / w)


def _estilo_eixos(ax, titulo):
    ax.set_title(titulo, fontsize=9, color="#102b50", loc="left", fontweight="bold")
    ax.tick_params(labelsize=7)
    for lado in ("top", "right"):
        ax.spines[lado].set_visible(False)


def _grafico_radar(seg):
    nomes = ["\n".join(textwrap.wrap(d[0], 16)) for d in seg["dominios"]]
    vals = [d[1] for d in seg["dominios"]]
    ang = [i * 2 * 3.141592653589793 / len(vals) for i in range(len(vals))]
    fig = plt.figure(figsize=(7.2, 4.3), dpi=170)
    ax = fig.add_subplot(111, polar=True)
    ax.set_theta_zero_location("N")
    ax.set_theta_direction(-1)
    ax.plot(ang + ang[:1], vals + vals[:1], color="#173e69", lw=1.8, label="Atual")
    ax.fill(ang + ang[:1], vals + vals[:1], color="#173e69", alpha=.18)
    ax.plot(ang + ang[:1], [seg["meta"]] * (len(vals) + 1), color="#4aa8f0", ls="--", lw=1.3, label=f"Meta ({seg['meta']})")
    ax.set_xticks(ang)
    ax.set_xticklabels(nomes, fontsize=6.5, color="#102b50")
    ax.set_ylim(0, 100)
    ax.set_yticks([20, 40, 60, 80, 100])
    ax.set_yticklabels(["20", "40", "60", "80", "100"], fontsize=6, color="#64748b")
    ax.grid(color="#e2e8f0")
    ax.set_title("Conformidade por domínio", fontsize=9, color="#102b50", loc="left", fontweight="bold", pad=16)
    ax.legend(fontsize=7, frameon=False, loc="upper right", bbox_to_anchor=(1.18, 1.12))
    return _img(fig, 125)


def _grafico_vuln(seg):
    v = seg["vulnerabilidades"]
    fig, ax = plt.subplots(figsize=(4.4, 3.0), dpi=170)
    for k, rot, cor in (("criticas", "Críticas", "#f87171"), ("altas", "Altas", "#fbbf24"), ("medias", "Médias", "#4aa8f0")):
        ax.plot(v["meses"], v[k], color=cor, lw=1.8, marker="o", ms=3, label=rot)
    ax.set_ylim(bottom=0)
    ax.grid(color="#e2e8f0")
    _estilo_eixos(ax, "Vulnerabilidades abertas")
    ax.legend(fontsize=7, frameon=False, ncol=3, loc="upper center", bbox_to_anchor=(.5, -.12))
    return _img(fig, 84)


def _grafico_zonas(seg):
    z = seg["zonas"][::-1]
    cores = ["#f87171" if x[1] >= 65 else "#fbbf24" if x[1] >= 45 else "#4ade80" for x in z]
    fig, ax = plt.subplots(figsize=(4.4, 3.0), dpi=170)
    ax.barh([x[0] for x in z], [x[1] for x in z], color=cores)
    ax.set_xlim(0, 100)
    ax.grid(axis="x", color="#e2e8f0")
    _estilo_eixos(ax, "Risco por zona de rede (0 a 100)")
    return _img(fig, 84)


def _serie(s, chave):
    """Devolve (datas, valores) da série ou None quando ela não tem capturas."""
    ser = s["series"].get(chave)
    if not ser or not ser["y"]:
        return None
    return [datetime.strptime(t, "%Y-%m-%d %H:%M:%S") for t in ser["t"]], ser["y"]


def _limite(s, chave, nivel):
    return (s.get("limites", {}).get(chave) or {}).get(nivel)


def _grafico_rede(s):
    """Latência e jitter (ms, eixo esquerdo) e perda de pacotes (%, eixo direito)."""
    fig, ax = plt.subplots(figsize=(7.2, 2.5), dpi=170)
    lat, jit, perda = _serie(s, "Latencia"), _serie(s, "Jitter"), _serie(s, "Perda")
    if lat:
        ax.fill_between(lat[0], lat[1], color="#4aa8f0", alpha=.15)
        ax.plot(*lat, color="#4aa8f0", lw=1.6, label="Latência (ms)")
    if jit:
        ax.plot(*jit, color="#a78bfa", lw=1.6, label="Jitter (ms)")
    if _limite(s, "Latencia", "alerta") is not None:
        ax.axhline(_limite(s, "Latencia", "alerta"), color="#fbbf24", ls="--", lw=1.1, label="Alerta (latência)")
    if _limite(s, "Latencia", "critico") is not None:
        ax.axhline(_limite(s, "Latencia", "critico"), color="#f87171", ls="--", lw=1.1, label="Crítico (latência)")
    ax.set_ylim(bottom=0)
    ax.set_ylabel("ms", fontsize=7)
    if perda:
        ax2 = ax.twinx()
        ax2.plot(*perda, color="#d97706", lw=1.4, label="Perda de pacotes (%)")
        if _limite(s, "Perda", "critico") is not None:
            ax2.axhline(_limite(s, "Perda", "critico"), color="#f87171", ls=":", lw=1.1, label="Crítico (perda)")
        ax2.set_ylim(bottom=0)
        ax2.set_ylabel("% de perda", fontsize=7)
        ax2.tick_params(labelsize=7)
        ax2.spines["top"].set_visible(False)
        h2, l2 = ax2.get_legend_handles_labels()
    else:
        h2, l2 = [], []
    return _fechar(fig, ax, "Qualidade da rede", extra=(h2, l2))


def _grafico_uso(s):
    fig, ax = plt.subplots(figsize=(7.2, 2.5), dpi=170)
    for k, cor, nome in (("CPU", "#173e69", "CPU"), ("RAM", "#4aa8f0", "RAM"), ("Disco", "#d97706", "Disco")):
        ser = _serie(s, k)
        if ser:
            ax.plot(*ser, color=cor, lw=1.6, label=nome)
            if _limite(s, k, "alerta") is not None:
                ax.axhline(_limite(s, k, "alerta"), color=cor, ls=":", lw=1, alpha=.8, label=f"Limite {nome}")
    ax.set_ylim(0, 100)
    return _fechar(fig, ax, "Utilização (%)")


def _fechar(fig, ax, titulo, extra=([], [])):
    ax.xaxis.set_major_formatter(mdates.DateFormatter("%H:%M"))
    ax.xaxis.set_major_locator(mdates.AutoDateLocator(maxticks=8))
    ax.tick_params(axis="both", labelsize=7)
    ax.set_title(titulo, fontsize=9, color="#102b50", loc="left", fontweight="bold")
    ax.grid(axis="y", color="#e2e8f0")
    for lado in ("top", "right"):
        ax.spines[lado].set_visible(False)
    handles, rotulos = ax.get_legend_handles_labels()
    handles, rotulos = handles + extra[0], rotulos + extra[1]
    if handles:
        ax.legend(handles, rotulos, fontsize=7, frameon=False, ncol=5, loc="upper center", bbox_to_anchor=(.5, -.18))
    buf = io.BytesIO()
    fig.savefig(buf, format="png", bbox_inches="tight")
    plt.close(fig)
    buf.seek(0)
    return Image(buf, width=174 * mm, height=62 * mm)


def _tabela(dados, larguras, estilos=()):
    t = Table(dados, colWidths=[l * mm for l in larguras], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), CLARO), ("LINEBELOW", (0, 0), (-1, -1), .4, BORDA),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f5f8fc")]), *estilos]))
    return t


def _rodape(canvas, doc, gerado):
    canvas.saveState()
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(MUDO)
    canvas.drawString(18 * mm, 10 * mm, f"Optikus | Relatório de cibersegurança | Gerado em {gerado}")
    canvas.drawRightString(192 * mm, 10 * mm, f"Página {doc.page}")
    canvas.restoreState()


def _cabecalho(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(NAVY)
    canvas.rect(0, A4[1] - 14 * mm, A4[0], 14 * mm, stroke=0, fill=1)
    canvas.setFillColor(colors.white)
    canvas.setFont("Helvetica-Bold", 11)
    canvas.drawString(18 * mm, A4[1] - 9 * mm, "OPTIKUS")
    canvas.setFont("Helvetica", 9)
    canvas.drawRightString(192 * mm, A4[1] - 9 * mm, "Painel de cibersegurança")
    canvas.restoreState()


def gerar_pdf(s):
    """Recebe o snapshot (dict) e devolve os bytes do PDF."""
    agora = _agora()
    gerado = agora.strftime("%d/%m/%Y às %H:%M:%S")
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=22 * mm, bottomMargin=18 * mm,
                            title="Relatório de cibersegurança", author="Optikus")
    st = []

    # Título e data/hora de criação
    st.append(Paragraph("Relatório de cibersegurança", ParagraphStyle("T", parent=H1, fontSize=20, spaceBefore=0)))
    st.append(Paragraph(f"Servidor {s['servidor']['hostname']} (ID {s['servidor']['id']}) | Período analisado: últimos {s['janela_min']} min", TXT))
    st.append(Paragraph(f" Analista Responsável: Eryka Lima", TXT))
    st.append(Paragraph(f"<b>Data e hora de criação:</b> {gerado} (horário de Brasília)", TXT))
    st.append(Spacer(1, 6))

    # Resumo em cartões
    cart = [[Paragraph("ÍNDICE DE RISCO", NOTA), Paragraph("NÍVEL", NOTA), Paragraph("CRÍTICOS", NOTA), Paragraph("ATENÇÃO", NOTA)],
            [Paragraph(f"<font size=18><b>{s['indice']}</b></font>/100", TXT),
             Paragraph(f"<font size=14 color='{COR_NIVEL.get(s['nivel'], '#102b50')}'><b>{s['nivel']}</b></font>", TXT),
             Paragraph(f"<font size=18><b>{s['criticos']}</b></font>", TXT),
             Paragraph(f"<font size=18><b>{s['atencao']}</b></font>", TXT)]]
    t = Table(cart, colWidths=[43.5 * mm] * 4)
    t.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), .6, BORDA), ("INNERGRID", (0, 0), (-1, -1), .4, BORDA),
                           ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#f8fafc")), ("TOPPADDING", (0, 0), (-1, -1), 6)]))
    st.append(t)

    # O que está acontecendo
    st.append(Paragraph("O que está acontecendo", H1))
    for par in _explicacao(s):
        st += [Paragraph(par, TXT), Spacer(1, 4)]

    # Indicadores por componente
    st.append(Paragraph("Indicadores dos componentes", H1))
    linhas = [[Paragraph(h, CEL_B) for h in ("Componente", "Atual", "Média", "Mínimo", "Máximo", "P95")]]
    for c in s["componentes"]:
        u, casas = c["unidade"], c.get("casas", CASAS_PADRAO)
        linhas.append([Paragraph(c["nome"], CEL_B)] + [Paragraph(f"{c[k]:.{casas}f}{u}".replace(".", ","), CEL) for k in ("atual", "media", "min", "max", "p95")])
    st.append(_tabela(linhas, [44, 26, 26, 26, 26, 26]))

    # Eventos suspeitos
    st.append(Paragraph("Eventos suspeitos", H1))
    if not s["eventos"]:
        st.append(Paragraph("Nenhum evento suspeito no período.", TXT))
    else:
        linhas = [[Paragraph(h, CEL_B) for h in ("Hora", "Severidade", "Comp.", "Valor", "Referência", "Possível ameaça", "Situação")]]
        estilos = []
        for i, e in enumerate(s["eventos"], start=1):
            bg, fg = COR_SEV.get(e["severidade"], ("#dcfce7", "#166534"))
            linhas.append([Paragraph(e["hora"], CEL), Paragraph(f"<font color='{fg}'><b>{e['severidade']}</b></font>", CEL),
                           Paragraph(e["componente"], CEL), Paragraph(e["valor"], CEL), Paragraph(e["referencia"], CEL),
                           Paragraph(e["ameaca"], CEL), Paragraph(e["situacao"], CEL)])
            estilos.append(("BACKGROUND", (1, i), (1, i), colors.HexColor(bg)))
        st.append(_tabela(linhas, [12, 20, 25, 20, 24, 48, 25], estilos))

    # Gráficos
    st.append(PageBreak())
    st.append(Paragraph("Gráficos do período", H1))
    st += [_grafico_rede(s), Spacer(1, 6), _grafico_uso(s)]

    # Análise de segurança (conformidade, vulnerabilidades e zonas de rede)
    seg = s.get("seguranca")
    if seg:
        st.append(PageBreak())
        st.append(Paragraph("Análise de segurança", H1))
        st.append(Paragraph(
            "Os gráficos a seguir mostram o quanto o ambiente atende ao modelo de cibersegurança (quanto mais perto de 100, melhor), "
            "como as vulnerabilidades abertas evoluíram mês a mês e em quais zonas da rede o risco é maior (quanto maior a pontuação, pior).", TXT))
        st.append(Spacer(1, 4))
        st.append(_grafico_radar(seg))
        lado = Table([[_grafico_vuln(seg), _grafico_zonas(seg)]], colWidths=[87 * mm, 87 * mm])
        lado.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0)]))
        st += [Spacer(1, 4), lado]
        if seg["dominios_abaixo_meta"]:
            st.append(Paragraph("<b>Domínios abaixo da meta:</b> " + ", ".join(seg["dominios_abaixo_meta"]) + ".", NOTA))

    # Recomendações
    st.append(Paragraph("Recomendações", H1))
    achados = [t for t in s["por_tipo"] if t["qtd"] > 0]
    if not achados:
        st.append(Paragraph("Sem ações imediatas. Mantenha o monitoramento e revise este relatório periodicamente.", TXT))
    for t in sorted(achados, key=lambda x: -x["qtd"]):
        chave = next((k for k in RECOMENDACOES if t["tipo"].startswith(k)), None)
        if chave:
            st.append(Paragraph(f"<b>{t['tipo']}</b> ({t['qtd']} ocorrência(s)): {RECOMENDACOES[chave]}", TXT))
            st.append(Spacer(1, 4))

    if seg:
        if seg["zonas_risco_alto"]:
            st.append(Paragraph("<b>Zonas de risco alto</b> (" + ", ".join(seg["zonas_risco_alto"]) +
                                "): priorize segmentação, revisão de regras de acesso e correção das vulnerabilidades críticas nessas zonas.", TXT))
            st.append(Spacer(1, 4))
        if seg["dominios_abaixo_meta"]:
            st.append(Paragraph(f"<b>Conformidade:</b> {len(seg['dominios_abaixo_meta'])} domínio(s) estão abaixo da meta de {seg['meta']}. "
                                "Comece pelos de menor pontuação, que concentram o maior ganho de segurança.", TXT))

    st.append(Spacer(1, 8))
    st.append(Paragraph(
        "<b>Como ler este relatório:</b> os eventos são <i>indícios</i> baseados em CPU, RAM, disco e rede, e não prova de ataque. "
        "Limites: os de alerta e crítico cadastrados para cada componente do servidor (CPU, RAM, disco, latência, jitter, perda de pacotes e segundos perdidos); "
        "variações bruscas entre capturas também são sinalizadas. "
        "Confirme sempre com logs, firewall e ferramentas de segurança antes de tomar decisões.", NOTA))

    doc.build(st, onFirstPage=lambda c, d: (_cabecalho(c, d), _rodape(c, d, gerado)),
              onLaterPages=lambda c, d: (_cabecalho(c, d), _rodape(c, d, gerado)))
    return buf.getvalue()


# ---------------- serviço web (Flask) ----------------
def criar_app():
    from flask import Flask, Response, request
    app = Flask(__name__)

    @app.after_request
    def cors(r):  # permite a dashboard (outra porta) chamar o serviço
        r.headers["Access-Control-Allow-Origin"] = "*"
        r.headers["Access-Control-Allow-Headers"] = "Content-Type"
        return r

    @app.route("/relatorio", methods=["POST", "OPTIONS"])
    def relatorio():
        if request.method == "OPTIONS":
            return "", 204
        try:
            pdf = gerar_pdf(request.get_json(force=True))
        except (KeyError, TypeError, ValueError) as e:
            return {"erro": f"snapshot inválido: {e}"}, 400
        return Response(pdf, mimetype="application/pdf",
                        headers={"Content-Disposition": "attachment; filename=relatorio-ciberseguranca.pdf"})

    return app


if __name__ == "__main__":
    if len(sys.argv) == 3:  # python relatorio_ciber.py snapshot.json saida.pdf
        with open(sys.argv[1], encoding="utf-8") as f, open(sys.argv[2], "wb") as out:
            out.write(gerar_pdf(json.load(f)))
        print("PDF gerado:", sys.argv[2])
    else:
        criar_app().run(host="0.0.0.0", port=5000)
