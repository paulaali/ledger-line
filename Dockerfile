FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs ./
COPY public ./public
COPY data ./data
ENV PORT=4175 HOST=0.0.0.0
EXPOSE 4175
CMD ["node", "server.mjs"]
