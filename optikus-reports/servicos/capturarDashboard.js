const puppeteer = require("puppeteer");
const path = require("path");
const fs = require("fs");

async function capturarTeste() {

    const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox"]
});

    try {

        const page = await browser.newPage();

        await page.setViewport({
            width: 1920,
            height: 1080,
            deviceScaleFactor: 1
        });

        await page.goto(process.env.OPTIKUS_URL, {
            waitUntil: "networkidle2",
            timeout: 30000
        });

        const pasta = path.join(
            __dirname,
            "../rede/relatorios"
        );

        fs.mkdirSync(pasta, { recursive: true });

        const caminhoImagem = path.join(
            pasta,
            "print-teste.png"
        );

        await page.screenshot({
            path: caminhoImagem,
            fullPage: true
        });

        console.log("Print capturado em:", caminhoImagem);

        return caminhoImagem;

    } finally {

        await browser.close();

    }
}

module.exports = {
    capturarTeste
};