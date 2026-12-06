const { WebClient } = require("@slack/web-api");
const path = require("path");

const slack = new WebClient(process.env.SLACK_BOT_TOKEN);

async function enviarMensagem(mensagem) {

    return await slack.chat.postMessage({
        channel: process.env.SLACK_CHANNEL_ID,
        text: mensagem
    });
}

async function enviarRelatorio(caminhoArquivo, titulo, mensagem) {

    return await slack.filesUploadV2({
        channel_id: process.env.SLACK_CHANNEL_ID,
        file: caminhoArquivo,
        filename: path.basename(caminhoArquivo),
        title: titulo,
        initial_comment: mensagem
    });
}

module.exports = {
    enviarMensagem,
    enviarRelatorio
};