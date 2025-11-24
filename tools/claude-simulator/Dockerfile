FROM node:22.19-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
USER node
EXPOSE 4010
CMD ["node", "src/server.js"]
