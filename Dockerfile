FROM node:24.22.3
MAINTAINER Johnny Blaesta<johnny.blasta@sundsvall.se>
# Microsofts paketkälla för samma Debian-version som node-imagen (12, bookworm).
# Källan för Debian 9 ger ett msodbcsql18 som inte går att installera här.
RUN curl -fsSL https://packages.microsoft.com/keys/microsoft.asc | gpg --dearmor -o /usr/share/keyrings/microsoft-prod.gpg
RUN curl -fsSL https://packages.microsoft.com/config/debian/12/prod.list > /etc/apt/sources.list.d/mssql-release.list
RUN apt-get update
RUN ACCEPT_EULA=Y apt-get install -y msodbcsql18
RUN ACCEPT_EULA=Y apt-get install -y mssql-tools18
RUN echo 'export PATH="$PATH:/opt/mssql-tools18/bin"' >> ~/.bashrc
RUN apt-get install -y unixodbc-dev
RUN apt-get install -y libgssapi-krb5-2
RUN mkdir /OrigoServer
WORKDIR /OrigoServer
# Med kod/ följer mallen conf/config.js. Den riktiga konfigurationen monteras över
# den när containern körs.
COPY ./kod/ ./
# sqlite3 kompileras här, eftersom den färdiga binären för sqlite3 6 kräver glibc 2.38
# och bookworm har 2.36. Inställningen ges till prebuild-install (som bara sqlite3 använder) i
# dess egen fil och inte till npm, som varnar för okända inställningar.
RUN echo "buildFromSource=true" > .prebuild-installrc && npm install && rm .prebuild-installrc
RUN mkdir /db
ENTRYPOINT npm start
EXPOSE 3001
