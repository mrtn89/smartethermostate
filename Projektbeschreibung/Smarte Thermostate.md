Projektbeschreibung:
Es werden mehrere MClimate TRV Vicki LoRaWAN Radiator Thermostat und einige dnt LW-eTRV LoRaWAN Radiator Thermostat eingesetzt.

Diese senden ihre Daten über Lorawan an einen Lorawan Server. In unserem Fall an den The Things Industries Server. 

Dort existiert bereits eine Anwendung in der die Thermostate registriert sind. 

Ziel 1:
Einen Node Red Flow entwerfen, der die Daten empfängt. Fehlerhafte Daten sollen erfasst werden und manuell eingesehen werden können. 

Um erfasste Daten zu standartisieren, gibt es sogenannte Smart Data Models. Eine Auflistung aller standartisierten Modelle findest du hier: https://github.com/smart-data-models. Mir ist sehr wichtig das die einzelnen Attribute mit denen wir arbeiten werden nach Möglichkeit standartisiert werden. Das ist nur dann nicht notwendig, wenn diese bereits dem standard entsprechen. Es kann vorkommen, das es keinen Standard gibt in den Smart Data Models. Wenn das der Fall ist, dann nutzen wir das Attribut und passen nur die Schreibweise an damit diese im Projekt einheitlich ist und einheitlich nach den Smart Data Models. Es kann auch sein, das es kein fertiges ganzheitliches Modell gibt aber das einzelne Attribute bereits in einem anderen Modell standartiisiert wurden. Dann übernehmen wir dies so.

In dem verbundenem Github Repo, findest du drei Payload beispiele von den Vicky Thermostaten. An denen kannst du dich bereits orientieren.

Es kann durchaus sein, das die dnt Thermostate einen anderen Payload senden. Dann wäre es gut, wenn es eine Verzeigung im Code gibt, der die unterschiedlichen Payloads wieder zusammenführt. Wenn dies nicht möglich sein sollte, halte zuerst Rücksprache mit mir.

Berücksichtige, dein Code muss dem Clean Code Prinzipien folgen. Er muss von Menschen lesbar und verständlich sein. Wo sinnvoll, muss es Kommentare im Code geben. Kürze Code nicht zu sehr ab wenn dies der Verständlichkeit schaded.

Ziel 2:
Es soll möglich sein, jedes einzelne Thermostat zu steuern. Die Kindersicherung muss aktivierbar und deaktivierbar sein. Temperaturen müssen geändert werden können. Manchmal ist auch auch hilfreich wenn Thermostate zeitlich gesteuert werden können. Beispiel: Der Hausmeister hat seine Arbeitszeit nur bis 17 Uhr. Es findet aber in einem bestimmten Raum eine Veranstaltung statt und dann soll dort die Temperatur entsprechend höher sein als normalerweise. Hier wäre eine Zeitsteuerung hilfreich ebendso eine erneute Absenkung nach der Veranstaltung.

Der Hausmeister hat keinen technischen Hintergrund, deswegen soll die Bedienung intuitiv und übersichtlich sowie verständlich sein.

Ziel 3:
Stellio Kontext Dateien erstellen. Im Github Repo findest du den entsprechenden Aufbau des Kontexthosters. Dies ist wichtig um die Pfade der Dateien richtig anlegen zu können. 
Ähnlich wie die Zahlreichen Beispiele, sollst du drei Kontext Dateien erstellen. Leg dazu in customContext eine context.jsonld an. In customDataModels, erstellst du einen unterordner für Infrastructure. Dort legst du einen Ordner namens smartethermostate an. Dort dann eine fields.jsonld und eine .json datei. 

Wichtig ist, das type in Node Red und im Stellio hinterher nahlos übereinstimmen und es hier keine Abweichungen gibt.



